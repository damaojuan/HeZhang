using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("合账本")]
[assembly: AssemblyProduct("合账本")]
[assembly: AssemblyDescription("本地个人账本")]
[assembly: AssemblyVersion("1.8.0.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]

namespace HeZhang
{
    internal static class Program
    {
        internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
        internal static bool Checking;
        internal static string ReviewCheckout;
        internal static ProjectFiles Files;
        internal static int Result = 1;
        [STAThread]
        static int Main(string[] args)
        {
            Checking = args.Length == 1 && args[0] == "--check";
            // A shortcut can open one pending checkout for inspection. It cannot
            // supply amounts, approve an operation, or change the ledger.
            DateTime minute;
            if (args.Length == 2 && args[0] == "--review-checkout" &&
                DateTime.TryParseExact(args[1], "yyyy-MM-dd'T'HH:mm", System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.None, out minute))
                ReviewCheckout = minute.ToString("yyyy-MM-dd'T'HH:mm", System.Globalization.CultureInfo.InvariantCulture);
            bool first;
            using (Mutex mutex = new Mutex(true, Checking ? null : @"Local\HeZhang.Standalone.8e9dc81c", out first))
            {
                if (!first) { MessageBox.Show("合账本已打开，请切换到现有窗口。", "合账本"); return 0; }
                try
                {
                    Directory.SetCurrentDirectory(Root);
                    Files = new ProjectFiles(Root, Checking);
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(Root, "runtime"));
                    using (MainForm window = new MainForm()) Application.Run(window);
                    return Checking ? Result : 0;
                }
                catch (Exception ex)
                {
                    Error("无法启动。请保留整个项目文件夹，并确认 Windows 已安装 WebView2 运行时。", ex);
                    return 1;
                }
                finally {
                    if (Checking && Files!=null) Files.FinishCheck(Root);
                    mutex.ReleaseMutex();
                }
            }
        }
        internal static void Error(string text, Exception ex)
        {
            if (Checking) {
                Console.Error.WriteLine(text + Environment.NewLine + ex);
                try { if(Files!=null) File.WriteAllText(Path.Combine(Root,"work","check-error.txt"),text+Environment.NewLine+ex); }
                catch(Exception) {}
            }
            else MessageBox.Show(text + Environment.NewLine + ex.Message, "合账本", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    internal sealed class Request
    {
        public int id { get; set; }
        public int rev { get; set; }
        public string op { get; set; }
        public string body { get; set; }
    }
    internal sealed class MainForm : Form
    {
        const string HostName = "hezhang.invalid";
        const string Origin = "https://hezhang.invalid/";
        const string Home = Origin + "index.html";
        readonly WebView2 view;
        readonly Vault vault;
        readonly string local;
        bool readingPicture;
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 116 * 1024 * 1024, RecursionLimit = 8 };
        readonly System.Windows.Forms.Timer deadline = new System.Windows.Forms.Timer { Interval = 35000 };
        protected override bool ShowWithoutActivation { get { return Program.Checking; } }

        internal MainForm()
        {
            Text = "合账本";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Program.Files.IsDark() ? Color.FromArgb(27, 28, 28) : Color.FromArgb(248, 247, 243);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96, 96);
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            // The design dimensions are logical pixels. A DPI-aware window uses
            // physical pixels for its outer bounds. Leave room for the taskbar.
            double scale = DeviceDpi / 96.0;
            int maxWidth = area.Width - (int)Math.Round(32 * scale);
            int maxHeight = area.Height - (int)Math.Round(36 * scale);
            Size = new Size(Math.Min((int)Math.Round(1380*scale), maxWidth), Math.Min((int)Math.Round(920*scale), maxHeight));
            MinimumSize = new Size(Math.Min((int)Math.Round(900*scale),maxWidth), Math.Min((int)Math.Round(620*scale),maxHeight));
            local = Program.Files.Root;
            if (Program.Checking) { Opacity = 0; ShowInTaskbar = false; }
            vault = new Vault(Program.Files.Data);
            view = new WebView2 {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = BackColor,
                CreationProperties = new CoreWebView2CreationProperties {
                    UserDataFolder = Program.Files.Profile, Language = "zh-CN",
                    IsInPrivateModeEnabled = true
                }
            };
            Controls.Add(view);
        }

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            try
            {
                if (Program.Checking)
                {
                    deadline.Tick += delegate { Program.Result = 6; Close(); };
                    deadline.Start();
                    TestVault();
                    Diagnostics.Files(Program.Files);
                    if(Program.Files.IsDark()) throw new InvalidOperationException("外观初始状态异常。");
                    Program.Files.SetAppearance("dark");
                    if(!Program.Files.IsDark()) throw new InvalidOperationException("深色外观保存失败。");
                    Program.Files.SetAppearance("light");
                    if(Program.Files.IsDark()) throw new InvalidOperationException("浅色外观保存失败。");
                    Program.Files.SetAppearance("dark");
                }
                string folder = Path.Combine(Program.Root, "ui");
                if (!File.Exists(Path.Combine(folder,"index.html"))) throw new FileNotFoundException("未找到 ui 目录下的主界面。");
                await view.EnsureCoreWebView2Async();
                var web = view.CoreWebView2;
                if (!String.Equals(Path.GetFullPath(web.Environment.UserDataFolder).TrimEnd(Path.DirectorySeparatorChar),
                                  Path.GetFullPath(Program.Files.Profile).TrimEnd(Path.DirectorySeparatorChar),StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("WebView2 配置目录被系统改写，已停止打开账本。");
                web.SetVirtualHostNameToFolderMapping(HostName, folder, CoreWebView2HostResourceAccessKind.Deny);
                web.Settings.AreDevToolsEnabled = false;
                web.Settings.AreDefaultContextMenusEnabled = false;
                web.Settings.AreBrowserAcceleratorKeysEnabled = false;
                web.Settings.AreHostObjectsAllowed = false;
                web.Settings.IsGeneralAutofillEnabled = false;
                web.Settings.IsPasswordAutosaveEnabled = false;
                web.Settings.IsStatusBarEnabled = false;
                web.Settings.IsZoomControlEnabled = true;
                web.Settings.IsWebMessageEnabled = true;
                web.Settings.IsSwipeNavigationEnabled = false;
                web.NavigationStarting += (s,a) => { if (a.Uri != Home) a.Cancel = true; };
                web.NewWindowRequested += (s,a) => { a.Handled = true; };
                web.PermissionRequested += (s,a) => { a.State = CoreWebView2PermissionState.Deny; };
                web.DownloadStarting += (s,a) => { a.Cancel = true; a.Handled = true; };
                web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                web.WebResourceRequested += (s,a) => {
                    if (!a.Request.Uri.StartsWith(Origin, StringComparison.Ordinal))
                        a.Response = web.Environment.CreateWebResourceResponse(null, 403, "Offline", "");
                };
                web.WebMessageReceived += ReceiveMessage;
                if (Program.Checking) web.NavigationCompleted += async (s,a) => { await SelfCheck(web, a.IsSuccess); };
                if (Program.Files.IsDark()) await web.AddScriptToExecuteOnDocumentCreatedAsync("window.initialLedgerTheme='dark';");
                if (Program.ReviewCheckout != null)
                    await web.AddScriptToExecuteOnDocumentCreatedAsync("window.initialCheckoutReview="+json.Serialize(Program.ReviewCheckout)+";");
                web.DocumentTitleChanged += (s,a) => {
                    Text = web.DocumentTitle == "合账本 · 合并多笔订单" ? web.DocumentTitle : "合账本";
                };
                web.Navigate(Home);
            }
            catch (Exception ex)
            {
                Program.Error("未能打开本地界面。请检查 WebView2 运行时和项目目录的读写权限。", ex);
                Close();
            }
        }
        async void ReceiveMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (e.Source != Home || view.CoreWebView2.Source != Home) return;
            int id = 0;
            string error = null;
            object value = null;
            try
            {
                Request msg = json.Deserialize<Request>(e.WebMessageAsJson);
                id = msg.id;
                switch(msg.op)
                {
                    case "read": value = vault.Read(false); break;
                    case "previous": value = vault.Read(true); break;
                    case "save": vault.Save(msg.body, msg.rev); value = true; break;
                    case "csv":
                    case "backup":
                        value = Program.Files.Export(msg.op=="csv",msg.body); break;
                    case "folder": value=Program.Files.Open(msg.body); break;
                    case "location": value=Program.Files.Root; break;
                    case "appearance":
                        Program.Files.SetAppearance(msg.body);
                        BackColor = msg.body=="dark" ? Color.FromArgb(27, 28, 28) : Color.FromArgb(248, 247, 243);
                        view.DefaultBackgroundColor=BackColor;
                        value=true;
                        break;
                    case "inbox": value=Program.Files.ListInbox(); break;
                    case "inboxRead": value=Program.Files.ReadInbox(msg.body); break;
                    case "capture":
                    case "pasteImage":
                        if(readingPicture) throw new InvalidOperationException("请等待上一张图片识别完成。");
                        readingPicture=true;
                        try {
                            using(Bitmap picture=Program.Checking ? Diagnostics.Sample() :
                                (msg.op=="capture" ? await ScreenReader.SelectAsync(this) : ScreenReader.ClipboardImage())) {
                                if(picture!=null) value=await ScreenReader.RecognizeAsync(picture);
                            }
                        } finally {readingPicture=false;}
                        break;
                    default: throw new InvalidOperationException("不支持的操作。");
                }
            }
            catch (CryptographicException) { error = "无法使用此 Windows 账户读取或加密账本。请检查账户，或从独立备份恢复。"; }
            catch (InvalidOperationException ex) { error = ex.Message; }
            catch (Exception) { error = "文件操作未完成。请检查可用空间、读写权限和文件占用。"; }
            if(!IsDisposed && !Disposing && view.CoreWebView2!=null) view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { id, value, error, rev = vault.Revision }));
        }

        // --check uses an independent temporary profile and synthetic records.
        // It never reads the production vault or opens a file dialog.
        void TestVault()
        {
            Vault test = new Vault(Directory.CreateDirectory(Path.Combine(local,"test")).FullName);
            string one = "{\"v\":\"模拟一\"}", two = "{\"v\":\"模拟二\"}";
            if (test.Read(false) != "") throw new Exception("Unexpected pre-existing test data.");
            test.Save(one,0);
            test.Save(two,1);
            if(test.Read(false)!=two || test.Read(true)!=one) throw new Exception("Protected save check failed.");
            try { test.Save(one,1); throw new Exception("Stale revision was accepted."); }
            catch (InvalidOperationException) { }
            File.Delete(Path.Combine(test.Folder,"ledger.bin"));
            File.Delete(Path.Combine(test.Folder,"previous.bin"));
        }
        async Task SelfCheck(CoreWebView2 web, bool ok)
        {
            try
            {
                if (!ok) throw new Exception("Navigation failed.");
                for(int i=0;i<60;i++)
                {
                    if (IsDisposed) return;
                    string stage = await web.ExecuteScriptAsync("document.documentElement.dataset.ready");
                    if (stage=="\"desktop\"") {
                        string dpi = await web.ExecuteScriptAsync("Math.round(96*devicePixelRatio)");
                        if (dpi != DeviceDpi.ToString(System.Globalization.CultureInfo.InvariantCulture))
                            throw new Exception("The WebView and host window disagree about DPI.");
                        string dark = await web.ExecuteScriptAsync("document.documentElement.dataset.theme==='dark' && document.querySelector('.themeSwitch')?.getAttribute('aria-checked')==='true' && getComputedStyle(document.documentElement).colorScheme==='dark'");
                        if(dark!="true") throw new Exception("Desktop appearance was not restored.");
                        await web.ExecuteScriptAsync("document.querySelector('.themeSwitch').click()");
                        for(int n=0;n<80;n++){
                            if(!Program.Files.IsDark() && await web.ExecuteScriptAsync("document.documentElement.dataset.theme==='light' && document.querySelector('.themeSwitch')?.getAttribute('aria-checked')==='false'")=="true") break;
                            await Task.Delay(50);
                        }
                        if(Program.Files.IsDark() || await web.ExecuteScriptAsync("document.documentElement.dataset.theme==='light'")!="true") throw new Exception("Desktop appearance change failed.");
                        await web.ExecuteScriptAsync("document.querySelector('[data-action=demo]').click()");
                        await Task.Delay(250);
                        string demo = await web.ExecuteScriptAsync("!!document.querySelector('[data-action=exitDemo]') && document.body.innerText.includes('净支出')");
                        if (demo!="true") throw new Exception("Demo did not open.");
                        string cardCheck = await web.ExecuteScriptAsync(@"(() => {
                          const start = document.querySelector('.net').textContent;
                          document.querySelector('.cardShortcut').click();
                          const ok = document.querySelector('#filterSource')?.value==='cmb'
                            && document.querySelector('.tabs .on')?.dataset.value==='expense'
                            && document.querySelector('.cardOriginal')?.textContent.includes('5,254.50')
                            && document.querySelectorAll('.cardChannel').length===3;
                          document.querySelector('[data-to=home]').click();
                          return ok && document.querySelector('.net').textContent===start;
                        })()");
                        if(cardCheck!="true") throw new Exception("Funding view check failed.");
                        if(File.Exists(Path.Combine(vault.Folder, "ledger.bin"))) throw new Exception("Demo persisted unexpectedly.");
                        await web.ExecuteScriptAsync(@"(() => {
                          document.querySelector('[data-action=exitDemo]').click();
                          document.querySelector('[data-action=new]').click();
                          const f=document.querySelector('#manualForm');
                          f.elements.cost.value='21.38';
                          f.elements.peer.value='模拟咖啡';
                          f.requestSubmit();
                        })()");
                        for(int n=0;n<40;n++)
                        {
                            await Task.Delay(75);
                            if(await web.ExecuteScriptAsync("document.querySelector('.net')?.innerText")=="\"¥21.38\"") break;
                        }
                        string sample = vault.Read(false);
                        if(!sample.Contains("模拟咖啡") || !sample.Contains("2138")) throw new Exception("Desktop message and save check failed.");
                        await Diagnostics.UserInterface(web,Program.Files);
                        var checkedData=vault.Read(false);
                        if(!checkedData.Contains("西湖面馆") || checkedData.Contains("data:image") || checkedData.Contains("preview") || checkedData.Length>12000)
                            throw new Exception("Unexpected contents in checked vault.");
                        Program.Result=0;
                        return;
                    }
                    await Task.Delay(120);
                }
                throw new Exception("Startup did not complete.");
            }
            catch(Exception ex) { Program.Error("自检失败",ex); Program.Result=5; }
            finally { if(!IsDisposed) Close(); }
        }
        protected override void Dispose(bool disposing)
        {
            if(disposing) deadline.Dispose();
            base.Dispose(disposing);
        }
    }
}
