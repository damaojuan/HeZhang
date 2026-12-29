using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;

namespace HeZhang
{
    internal static class ScreenReader
    {
        const long MaxPixels = 12000000;
        static void SizeCheck(int w,int h)
        {
            if (w<40 || h<25) throw new InvalidOperationException("选择范围太小，请把商户、日期和金额一起框入。");
            if (w>9000 || h>9000 || (long)w*h>MaxPixels)
                throw new InvalidOperationException("画面太大，请分几次截取清晰的账单明细。");
        }
        internal static Bitmap ClipboardImage()
        {
            try {
                if(Clipboard.ContainsImage()) {
                    using(Image picture = Clipboard.GetImage()) {
                        if (picture!=null) {
                            SizeCheck(picture.Width,picture.Height);
                            return new Bitmap(picture);
                        }
                    }
                }
            }
            catch(ExternalException) { throw new InvalidOperationException("暂时无法读取剪贴板，请重新复制截图再试。"); }
            throw new InvalidOperationException("剪贴板中没有可用的图片。请先在微信打开账单并复制截图，或使用「框选画面」。");
        }

        // Only the user-selected rectangle is copied, after the overlay is gone.
        internal static async Task<Bitmap> SelectAsync(Form owner)
        {
            try {
                owner.Hide();
                await Task.Delay(230);
                Rectangle area;
                using(var picker = new AreaPicker()) {
                    if(picker.ShowDialog()!=DialogResult.OK) return null;
                    area=picker.Area;
                }
                SizeCheck(area.Width,area.Height);
                await Task.Delay(140);
                var picture = new Bitmap(area.Width,area.Height,PixelFormat.Format32bppRgb);
                try {
                    using(var g=Graphics.FromImage(picture))
                        g.CopyFromScreen(area.Location,Point.Empty,area.Size,CopyPixelOperation.SourceCopy);
                    return picture;
                } catch {
                    picture.Dispose();
                    throw new InvalidOperationException("当前窗口无法截取。可以复制一张账单截图后粘贴。");
                }
            } finally {
                if(!owner.IsDisposed) { owner.Show(); owner.Activate(); }
            }
        }

        // The reading step receives pixels only. It never enumerates windows,
        // starts WeChat, opens account data, writes screenshots or performs I/O.
        internal static Task<object> RecognizeAsync(Bitmap picture)
        {
            return Task.Run(async delegate {
                try { return await RecognizeCore(picture).ConfigureAwait(false); }
                catch(InvalidOperationException ex) {
                    if (ex.Message.StartsWith("请") || ex.Message.StartsWith("画面") || ex.Message.StartsWith("选择")) throw;
                    throw new InvalidOperationException("无法完成本机识别，请确认 Windows 简体中文的文字识别组件可用，或改用原始账单文件。");
                } catch(Exception) {
                    throw new InvalidOperationException("Windows 中文识别未能处理这张图。可换用清晰截图，或直接导入微信个人对账文件。");
                }
            });
        }
        static async Task<object> RecognizeCore(Bitmap picture)
        {
            int w=picture.Width,h=picture.Height;
            SizeCheck(w,h);
            OcrEngine engine=OcrEngine.TryCreateFromLanguage(new Language("zh-Hans-CN"));
            if(engine==null) throw new InvalidOperationException("请在 Windows 的简体中文语言选项中确认已安装文字识别功能，或直接导入账单文件。");
            double max=Math.Min(9000.0,OcrEngine.MaxImageDimension);
            double target=w<800?2.25:w<1450?1.6:1.0;
            double scale=Math.Min(target,Math.Min(max/Math.Max(w,h),Math.Sqrt(13000000.0/((long)w*h))));
            int width=(int)(w*scale),height=(int)(h*scale);
            byte[] pixels;
            using(var bmp=new Bitmap(width,height,PixelFormat.Format32bppArgb)) {
                using (var g=Graphics.FromImage(bmp)) {
                    g.Clear(Color.White);
                    g.InterpolationMode=InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode=PixelOffsetMode.HighQuality;
                    g.DrawImage(picture,new Rectangle(0,0,width,height),0,0,w,h,GraphicsUnit.Pixel);
                }
                var bits=bmp.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
                try {
                    pixels=new byte[width*height*4];
                    Marshal.Copy(bits.Scan0,pixels,0,pixels.Length);
                } finally { bmp.UnlockBits(bits); }
            }
            int dark=0,bright=0;
            for(int i=0;i<pixels.Length;i+=148) {
                if(pixels[i+1]<90) dark++;
                if(pixels[i+1]>155) bright++;
            }
            bool invert=dark>bright;
            for(int i=0;i<pixels.Length;i+=4) {
                // Preserve contrast on gray timestamps and green incoming amounts.
                int v=(pixels[i]+2*pixels[i+1]+pixels[i+2])/4;
                if(invert)v=255-v;
                v=Math.Max(0,Math.Min(255,(int)((v-205)*1.23)+205));
                pixels[i]=pixels[i+1]=pixels[i+2]=(byte)v;
                pixels[i+3]=255;
            }
            IBuffer buffer;
            using(var writer=new DataWriter()) { writer.WriteBytes(pixels); buffer=writer.DetachBuffer(); }
            Array.Clear(pixels,0,pixels.Length);
            var words=new List<object>();
            using (var src=SoftwareBitmap.CreateCopyFromBuffer(buffer,BitmapPixelFormat.Bgra8,width,height,BitmapAlphaMode.Ignore)) {
                var finished=new TaskCompletionSource<OcrResult>();
                var op=engine.RecognizeAsync(src);
                op.Completed=delegate(Windows.Foundation.IAsyncOperation<OcrResult> job,Windows.Foundation.AsyncStatus status) {
                    try { finished.TrySetResult(job.GetResults()); } catch(Exception ex) {finished.TrySetException(ex);}
                };
                var recognized=await finished.Task.ConfigureAwait(false);
                int index=0;
                foreach(var line in recognized.Lines) {
                    foreach(var word in line.Words) {
                        var b=word.BoundingRect;
                        if(words.Count>=4500) throw new InvalidOperationException("画面包含的文字过多，请分段截取。");
                        words.Add(new { t=word.Text, x=(int)b.X, y=(int)b.Y, w=(int)b.Width, h=(int)b.Height, line=index });
                    }
                    index++;
                }
            }
            string preview;
            using (var s=new MemoryStream()) {
                var codec=Array.Find(ImageCodecInfo.GetImageEncoders(),c=>c.MimeType=="image/jpeg");
                using(var settings=new EncoderParameters(1)) {
                    settings.Param[0]=new EncoderParameter(System.Drawing.Imaging.Encoder.Quality,93L);
                    picture.Save(s,codec,settings);
                }
                preview=Convert.ToBase64String(s.GetBuffer(),0,(int)s.Length);
            }
            return new {width,height,words,preview};
        }
    }

    internal sealed class AreaPicker : Form
    {
        bool dragging;
        Point start;
        internal Rectangle Area {get;private set;}
        readonly Font hintFont=new Font("Microsoft YaHei UI",13,FontStyle.Bold);
        [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
        static Point CursorPixel() { Point p; if(!GetCursorPos(out p)) throw new InvalidOperationException("未获得指针位置。"); return p; }
        internal AreaPicker()
        {
            AutoScaleMode=AutoScaleMode.None;
            Text="合账本 · 选取微信账单";
            FormBorderStyle=FormBorderStyle.None;
            TopMost=true; ShowInTaskbar=false;
            StartPosition=FormStartPosition.Manual;
            Bounds=SystemInformation.VirtualScreen;
            KeyPreview=true; DoubleBuffered=true;
            BackColor=Color.FromArgb(11,34,32);
            Opacity=0.36;
            Cursor=Cursors.Cross;
            MouseDown += Begin;
            MouseMove += DragArea;
            MouseUp += End;
            KeyDown += (s,a)=>{ if(a.KeyCode==Keys.Escape) DialogResult=DialogResult.Cancel; };
            Deactivate += (s,a)=>{ if(Visible && DialogResult==DialogResult.None) DialogResult=DialogResult.Cancel; };
        }
        protected override void OnShown(EventArgs e) { base.OnShown(e); Bounds=SystemInformation.VirtualScreen; Activate(); }
        void Begin(object sender,MouseEventArgs e) {
            if(e.Button==MouseButtons.Right) { DialogResult=DialogResult.Cancel; return; }
            if(e.Button!=MouseButtons.Left)return;
            start=CursorPixel(); dragging=true; Capture=true; Invalidate();
        }
        internal static Rectangle SelectArea(Point a,Point b,Rectangle desktop) {
            return Rectangle.Intersect(Rectangle.FromLTRB(Math.Min(a.X,b.X),Math.Min(a.Y,b.Y),Math.Max(a.X,b.X),Math.Max(a.Y,b.Y)),desktop);
        }
        void DragArea(object sender,MouseEventArgs e) {
            if(!dragging)return;
            Area=SelectArea(start,CursorPixel(),SystemInformation.VirtualScreen);
            Invalidate();
        }
        void End(object sender,MouseEventArgs e){
            if(!dragging||e.Button!=MouseButtons.Left)return;
            DragArea(sender,e); dragging=false; Capture=false;
            DialogResult=Area.Width<4||Area.Height<4?DialogResult.Cancel:DialogResult.OK;
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            if(dragging) {
                Rectangle r=RectangleToClient(Area);
                using(var fill=new SolidBrush(Color.FromArgb(200,255,243))) e.Graphics.FillRectangle(fill,r);
                using(var pen=new Pen(Color.FromArgb(0,255,155),5)) e.Graphics.DrawRectangle(pen,r);
            } else {
                const string label="拖动框选微信账单  ·  包含日期、商户、金额  ·  Esc 或右键取消";
                foreach(var screen in Screen.AllScreens) {
                    var box=RectangleToClient(screen.WorkingArea);
                    var size=TextRenderer.MeasureText(label,hintFont);
                    var hint=new Rectangle(box.Left+(box.Width-size.Width)/2-15,box.Top+18,size.Width+30,size.Height+20);
                    e.Graphics.FillRectangle(Brushes.Black,hint);
                    TextRenderer.DrawText(e.Graphics,label,hintFont,hint,Color.White,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
                }
            }
        }
        protected override void Dispose(bool disposing){ if(disposing)hintFont.Dispose(); base.Dispose(disposing); }
    }
}
