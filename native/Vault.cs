using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

namespace HeZhang
{
    // The cleartext ledger never goes through a temporary file. Protect all revisions
    // with the Windows account before writing; replace the old file atomically.
    internal sealed class Vault
    {
        internal readonly string Folder;
        readonly string current;
        readonly string previous;
        readonly UTF8Encoding utf8 = new UTF8Encoding(false, true);
        bool readSucceeded;
        long observedStamp;
        int revision;
        internal int Revision { get { return revision; } }
        internal Vault(string folder)
        {
            Folder = folder;
            current = Path.Combine(folder, "ledger.bin");
            previous = Path.Combine(folder, "previous.bin");
        }
        long Stamp()
        {
            ProjectFiles.Plain(Folder);
            FileInfo file = new FileInfo(current);
            return file.Exists ? file.LastWriteTimeUtc.Ticks : 0;
        }
        internal string Read(bool older)
        {
            string file = older ? previous : current;
            if (!older) observedStamp = Stamp();
            if (!File.Exists(file))
            {
                if (older) throw new InvalidOperationException("没有可用的上一版账本。");
                if (File.Exists(previous))
                    throw new InvalidOperationException("未找到当前账本，已保留上一版。请先读取上一版或恢复备份。");
                readSucceeded = true;
                return "";
            }
            ProjectFiles.Plain(Folder);
            ProjectFiles.Plain(file);
            if (new FileInfo(file).Length > 42 * 1024 * 1024)
                throw new InvalidOperationException("账本文件过大，请使用备份。");
            byte[] cipher = File.ReadAllBytes(file);
            byte[] clear = ProtectedData.Unprotect(cipher, null, DataProtectionScope.CurrentUser);
            string result;
            try { result = utf8.GetString(clear); }
            finally { Array.Clear(clear, 0, clear.Length); }
            if (!older) readSucceeded = true;
            return result;
        }
        internal void Save(string text, int clientVersion)
        {
            if (clientVersion != revision || Stamp() != observedStamp)
                throw new InvalidOperationException("账本已被其他窗口修改，请重新打开后再试。");
            if (String.IsNullOrWhiteSpace(text) || !text.StartsWith("{") || utf8.GetByteCount(text) > 40 * 1024 * 1024)
                throw new InvalidOperationException("账本内容为空或已超过 40 MB。");
            ProjectFiles.Plain(Folder);
            if (File.Exists(current)) ProjectFiles.Plain(current);
            if (File.Exists(previous)) ProjectFiles.Plain(previous);
            string temp = Path.Combine(Folder, Guid.NewGuid().ToString("N") + ".part");
            byte[] clear = utf8.GetBytes(text);
            byte[] cipher;
            try { cipher = ProtectedData.Protect(clear, null, DataProtectionScope.CurrentUser); }
            finally { Array.Clear(clear, 0, clear.Length); }
            try
            {
                using (FileStream stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    stream.Write(cipher, 0, cipher.Length);
                    stream.Flush(true);
                }
                if (File.Exists(current))
                {
                    string fallback = readSucceeded ? previous :
                        Path.Combine(Folder, "unreadable-" + Guid.NewGuid().ToString("N") + ".bin");
                    File.Replace(temp, current, fallback);
                }
                else File.Move(temp, current);
                revision++;
                readSucceeded = true;
                observedStamp = Stamp();
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
    }
}
