using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace HeZhang
{
    // --check is isolated from the real inbox, user desktop and clipboard.
    internal static class Diagnostics
    {
        internal static void Files(ProjectFiles files)
        {
            if(!files.Checking) throw new Exception("Only available in a self-check.");
            if(!Path.GetTempPath().StartsWith(files.Root,StringComparison.OrdinalIgnoreCase))
                throw new Exception("Incorrect working directory.");
            string file=files.Export(true,"test"), backup=files.Export(false,"test");
            if(File.ReadAllText(Path.Combine(files.Exports,file))!="test" || File.ReadAllText(Path.Combine(files.Backups,backup))!="test")
                throw new Exception("Local exports did not complete.");
            if(AreaPicker.SelectArea(new Point(42,610),new Point(-138,40),new Rectangle(-400,0,1400,900))!=new Rectangle(-138,40,180,570))
                throw new Exception("Screen selection coordinates failed.");
            string csv="交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注\r\n"+
                "2026-11-17 12:08:21,商户消费,西湖面馆,午饭,支出,68.50,招商银行储蓄卡(1234),支付成功,981111,171111,/\r\n";
            File.WriteAllText(Path.Combine(files.Inbox,"微信支付账单-自检.csv"),csv,new UTF8Encoding(true));
            string bank="记账日期,币种,交易金额,联机余额,交易摘要,对手信息\r\n2026-11-17,CNY,-68.50,9000.00,快捷支付,财付通-西湖面馆\r\n";
            File.WriteAllText(Path.Combine(files.Inbox,"招商银行-自检.csv"),bank,new UTF8Encoding(true));
            File.WriteAllText(Path.Combine(files.Inbox,"~$临时.csv"),"ignore");
            File.WriteAllText(Path.Combine(files.Inbox,"无关文件.exe.txt.tmp"),"ignore");
            Directory.CreateDirectory(Path.Combine(files.Inbox,"older"));
            File.WriteAllText(Path.Combine(files.Inbox,"older","旧文件.csv"),"ignore");
            try { files.ReadInbox("..\\other"); throw new Exception("Invalid file ticket was accepted."); }
            catch(InvalidOperationException) {}
        }

        internal static Bitmap Sample()
        {
            var b=new Bitmap(620,370);
            using(var g=Graphics.FromImage(b))
            using(var head=new Font("Microsoft YaHei UI",16,FontStyle.Bold))
            using(var title=new Font("Microsoft YaHei UI",17,FontStyle.Regular))
            using(var detail=new Font("Microsoft YaHei UI",13,FontStyle.Regular)) {
                g.Clear(Color.White);
                g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                g.DrawString("2026年11月",head,Brushes.Black,25,16);
                string[] peers={"西湖面馆","城南书店","地铁乘车"};
                string[] costs={"-68.50","+28.00","-4.00"};
                string[] times={"11月17日 12:08","11月16日 17:40","11月16日 08:22"};
                for(int i=0;i<peers.Length;i++){
                    int y=76+i*96;
                    g.DrawString(peers[i],title,Brushes.Black,50,y);
                    g.DrawString(costs[i],title,i==1?Brushes.SeaGreen:Brushes.Black,455,y);
                    g.DrawString(times[i],detail,Brushes.Gray,50,y+36);
                    g.DrawLine(Pens.Gainsboro,35,y+76,590,y+76);
                }
            }
            return b;
        }
        static async Task Wait(CoreWebView2 web,string condition,string stage)
        {
            for(int attempt=0;attempt<80;attempt++) {
                if ((await web.ExecuteScriptAsync("!!("+condition+")"))=="true") return;
                await Task.Delay(100);
            }
            string detail=await web.ExecuteScriptAsync("document.querySelector('#dialogError:not([hidden]),#dialog[open] .explanation,.fileError')?.innerText");
            throw new Exception(stage+" / "+detail);
        }
        static async Task RunScript(CoreWebView2 web,string js)
        {
            string result=await web.ExecuteScriptAsync("(()=>{try{"+js+";return 'ok';}catch(e){return e.message;}})()");
            if (result!="\"ok\"") throw new Exception("UI action failed "+result);
        }
        internal static async Task UserInterface(CoreWebView2 web,ProjectFiles files)
        {
            if(!files.Checking) throw new Exception("Not a test context");
            await RunScript(web,@"document.querySelector('[data-to=import]').click();
                document.querySelector('[data-action=capture]').click();");
            await Wait(web,"document.querySelectorAll('.scanRow').length===3","OCR input");
            await RunScript(web,@"const row=document.querySelector('.scanRow'), field=n=>row.querySelector('[name='+n+']');
                if(field('day').value!=='2026-11-17'||field('cost').value!=='68.50'||field('peer').value!=='西湖面馆') throw Error('OCR field mismatch');
                const all=document.querySelectorAll('.scanRow');
                for(const [idx,k] of ['expense','income','expense'].entries())
                    all[idx].querySelector('[name=kind]').value=k;
                field('method').value='储蓄卡';
                if (field('method').value!=='储蓄卡') throw Error('No generic debit option');
                document.querySelector('#scanConfirmed').click();
                document.querySelector('button[form=pictureForm]').click();
                if(document.querySelector('.previewNums b')?.innerText!=='3')throw Error('Preview mismatch');
                document.querySelector('[data-action=commitImport]').click();");
            await Wait(web,"document.querySelector('.net')?.innerText==='¥72.50'","Screen commit");
            await RunScript(web,@"document.querySelector('[data-to=import]').click();document.querySelector('[data-action=inbox]').click();");
            await Wait(web,"document.querySelectorAll('.pickFile:checked').length===2","Inbox listing");
            await RunScript(web,@"document.querySelector('[data-action=readInbox]').click()");
            await Wait(web,"document.querySelector('[data-overlap]') && !document.body.classList.contains('busy')","Cross-import preview");
            await RunScript(web,@"const pick=document.querySelector('[data-overlap]');
                if(!document.querySelector('[data-action=commitImport]').disabled)throw Error('Missing overlap confirmation');
                pick.selectedIndex=1;pick.dispatchEvent(new Event('change',{bubbles:true}));
                const totals=[...document.querySelectorAll('.previewNums b')].map(el=>el.textContent).join(',');
                if(totals!=='1,1,1,0') throw Error('Preview totals '+totals);
                document.querySelector('[data-action=commitImport]').click();");
            await Wait(web,"document.querySelector('.net')?.innerText==='¥72.50'","Triple-source matching");
        }
    }
}
