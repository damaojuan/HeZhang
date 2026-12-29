using System;
using System.IO;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;

namespace HeZhang
{
    // All directories are application-relative. No fallback to Documents, AppData,
    // the system temp directory, a working directory or a caller-provided path.
    internal sealed class ProjectFiles
    {
        internal readonly string Root, Profile, Inbox, Backups, Exports, Data;
        internal readonly bool Checking;
        internal const long MaxBytes = 24L * 1024 * 1024;
        readonly Dictionary<string, FileInfo> recent = new Dictionary<string, FileInfo>();
        static readonly HashSet<string> accepted = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            ".zip", ".csv", ".xlsx", ".tsv", ".txt", ".pdf"
        };

        internal static void Plain(string path)
        {
            if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("项目目录中出现了链接，请换用项目内的普通文件或文件夹。");
        }
        static string Folder(string parent, string leaf)
        {
            Plain(parent);
            string path = Path.Combine(parent, leaf);
            Directory.CreateDirectory(path);
            Plain(path);
            return path;
        }
        internal ProjectFiles(string appRoot, bool checking)
        {
            Checking = checking;
            string work = Folder(appRoot,"work");
            Root = checking ? Folder(Folder(work,"checks"),Guid.NewGuid().ToString("N")) : appRoot;
            string temp = Folder(checking ? Root : work,"temp");
            foreach (var v in new [] { "TEMP", "TMP", "TMPDIR" })
                Environment.SetEnvironmentVariable(v, temp, EnvironmentVariableTarget.Process);
            Profile = Folder(Root, ".webview");
            Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", Profile, EnvironmentVariableTarget.Process);
            Inbox = Folder(Root, "incoming");
            Backups = Folder(Root, "backups");
            Exports = Folder(Root, "exports");
            Data = Folder(Root, "data");
        }

        // This preference lives outside the financial ledger and its backups.
        // The file and both permitted values are fixed by the app.
        internal bool IsDark()
        {
            try {
                Plain(Data);
                string target = Path.Combine(Data,"appearance.txt");
                if (!File.Exists(target)) return false;
                Plain(target);
                return new FileInfo(target).Length <= 16 && File.ReadAllText(target,Encoding.ASCII).Trim()=="dark";
            } catch (IOException) { return false; }
              catch (UnauthorizedAccessException) { return false; }
              catch (InvalidOperationException) { return false; }
        }

        internal void SetAppearance(string value)
        {
            if (value!="light" && value!="dark") throw new InvalidOperationException("无效的外观选项。");
            Plain(Data);
            string target=Path.Combine(Data,"appearance.txt");
            string temporary=Path.Combine(Data,"appearance-"+Guid.NewGuid().ToString("N")+".tmp");
            try {
                using (var file=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    byte[] bytes=Encoding.ASCII.GetBytes(value);
                    file.Write(bytes,0,bytes.Length);
                    file.Flush(true);
                }
                if (File.Exists(target)) {
                    // A scanner may briefly hold the previous theme file after a rapid switch.
                    for (int attempt=0; ; attempt++) {
                        Plain(target);
                        try { File.Replace(temporary,target,null); break; }
                        catch (IOException ex) {
                            int code=ex.HResult & 0xFFFF;
                            if (attempt>=3 || (code!=32 && code!=33 && code!=1175) ||
                                !File.Exists(temporary) || !File.Exists(target)) throw;
                            Thread.Sleep(20*(attempt+1));
                        }
                    }
                } else File.Move(temporary,target);
            } finally {
                if (File.Exists(temporary)) File.Delete(temporary);
            }
        }

        internal bool Open(string key)
        {
            if (Checking) throw new InvalidOperationException("自检期间禁止打开文件夹。");
            string dir;
            switch (key) {
                case "root": dir=Root; break;
                case "incoming": dir=Inbox; break;
                case "backups": dir=Backups; break;
                case "exports": dir=Exports; break;
                case "cardTemplate":
                    Plain(Root);
                    string templates = Path.Combine(Root, "outputs");
                    dir = Path.Combine(templates, "accounts-v15");
                    if(!Directory.Exists(templates)) throw new InvalidOperationException("银行卡模板目录不存在，请检查项目中的 outputs 文件夹。");
                    Plain(templates);
                    if(!Directory.Exists(dir)) throw new InvalidOperationException("未找到银行卡模板文件夹，请检查 outputs 下的 accounts-v15。");
                    break;
                default: throw new InvalidOperationException("未知的项目目录。");
            }
            Plain(dir);
            Process.Start(new ProcessStartInfo {FileName=dir, Verb="open", UseShellExecute=true});
            return true;
        }

        internal string Export(bool csv, string body)
        {
            if (String.IsNullOrEmpty(body)) throw new InvalidOperationException("导出内容为空。");
            string dir = csv ? Exports : Backups;
            Plain(dir);
            string name = (csv ? "合账本-明细-" : "合账本-备份-") +
                DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + "-" + Guid.NewGuid().ToString("N").Substring(0,6)
                + (csv ? ".csv" : ".hzbook");
            string target = Path.Combine(dir,name), part=target+".part";
            using (var stream = new FileStream(part,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                try {
                    var bytes = new UTF8Encoding(false,true).GetBytes(body);
                    stream.Write(bytes,0,bytes.Length);
                    stream.Flush(true);
                } catch {
                    stream.Dispose();
                    File.Delete(part);
                    throw;
                }
            }
            try { File.Move(part,target); }
            finally { if(File.Exists(part)) File.Delete(part); }
            return name;
        }

        // List names and sizes on demand. A short-lived ticket, never a WebView
        // file path, authorizes each selected read from this one flat folder.
        internal object ListInbox()
        {
            recent.Clear();
            Plain(Inbox);
            var results = new List<object>();
            var dir = new DirectoryInfo(Inbox);
            foreach (var f in dir.EnumerateFiles("*",SearchOption.TopDirectoryOnly)) {
                if (!accepted.Contains(f.Extension) || f.Name.StartsWith(".") || f.Name.StartsWith("~$") ||
                    (f.Attributes & (FileAttributes.Hidden|FileAttributes.System|FileAttributes.ReparsePoint|FileAttributes.Directory))!=0)
                    continue;
                if (results.Count >= 500) {
                    recent.Clear();
                    throw new InvalidOperationException("收件夹超过 500 份文件，请将往期原件分到子文件夹。");
                }
                string ticket = Guid.NewGuid().ToString("N");
                long size = f.Length;
                long stamp = f.LastWriteTimeUtc.Ticks;
                if (size > 0 && size <= MaxBytes) recent.Add(ticket,f);
                results.Add(new {ticket, name=f.Name, size, modified=f.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")});
            }
            return new { folder=Inbox, files=results };
        }
        internal string ReadInbox(string ticket)
        {
            Plain(Inbox);
            FileInfo f;
            if (ticket==null || !recent.TryGetValue(ticket,out f))
                throw new InvalidOperationException("文件选择已过期，请重新读取收件夹。");
            recent.Remove(ticket);
            if (!String.Equals(f.DirectoryName,Inbox,StringComparison.OrdinalIgnoreCase) || !accepted.Contains(f.Extension))
                throw new InvalidOperationException("请从项目收件夹选择账单。");
            long size=f.Length, stamp=f.LastWriteTimeUtc.Ticks;
            const string changed = "账单已变动、尚未下载完或正在被使用，请刷新收件夹后再试。";
            Plain(f.FullName);
            using (var stream=new FileStream(f.FullName,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                f.Refresh();
                if (!f.Exists || (f.Attributes & FileAttributes.ReparsePoint)!=0 || stream.Length!=size || size>MaxBytes ||
                    size<=0 || f.LastWriteTimeUtc.Ticks!=stamp) throw new InvalidOperationException(changed);
                byte[] bytes=new byte[(int)size];
                try {
                    int n=0;
                    while(n<bytes.Length) {
                        int k=stream.Read(bytes,n,bytes.Length-n);
                        if(k<=0) throw new InvalidOperationException(changed);
                        n+=k;
                    }
                    return Convert.ToBase64String(bytes);
                } finally { Array.Clear(bytes,0,bytes.Length); }
            }
        }

        // Only a newly generated, private check directory can be cleaned up.
        // Do not traverse any directory junction, even in a test profile.
        static bool DeleteTestTree(DirectoryInfo dir)
        {
            if(!dir.Exists) return true;
            if((dir.Attributes & FileAttributes.ReparsePoint)!=0) return false;
            foreach(var f in dir.EnumerateFiles()) {
                if ((f.Attributes & FileAttributes.ReparsePoint)!=0) return false;
                f.Delete();
            }
            foreach(var child in dir.EnumerateDirectories()) if(!DeleteTestTree(child)) return false;
            dir.Delete(false);
            return true;
        }
        internal void FinishCheck(string appRoot)
        {
            Guid id;
            if (!Checking || !String.Equals(Path.GetDirectoryName(Root),Path.Combine(appRoot,"work","checks"),StringComparison.OrdinalIgnoreCase)
                || !Guid.TryParseExact(Path.GetFileName(Root),"N",out id)) return;
            for(int i=0;i<20;i++) {
                try {
                    Plain(Path.Combine(appRoot,"work"));
                    Plain(Path.Combine(appRoot,"work","checks"));
                    if (DeleteTestTree(new DirectoryInfo(Root))) break;
                } catch (IOException) { }
                  catch (UnauthorizedAccessException) { }
                  catch (InvalidOperationException) { return; }
                Thread.Sleep(120);
            }
        }
    }
}
