// 安装、卸载、用户设置、开机自启与可选导入 Lively / Wallpaper Engine。
// 只写当前用户的启动项、HKCU\Software\AINewsCover 与安装目录自己的文件，不要管理员权限。
// 注意：系统自带的 csc 只支持 C# 5。
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Installer
{
    public const string AppName = "AI news cover";
    public const string ReadyEvent = @"Local\AI-news-cover.Ready";
    public const string QuitEvent = @"Local\AI-news-cover.Quit";
    const string WebView2Page = "https://developer.microsoft.com/microsoft-edge/webview2/";
    const string PrefKey = @"Software\AINewsCover";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string RunName = "AI-news-cover-Opener";
    const string OldRunName = "AINewsCoverOpener";

    public static readonly string InstallDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AI-news-cover");
    public static readonly string InstalledExe = Path.Combine(InstallDir, "AI-news-cover.exe");
    public static readonly string WebRoot = Path.Combine(InstallDir, "www");
    public static readonly string DataDir = Path.Combine(InstallDir, "webview-data");

    public static bool IsInstalledCopy()
    {
        try { return string.Equals(Path.GetFullPath(Application.ExecutablePath), InstalledExe, StringComparison.OrdinalIgnoreCase); }
        catch { return false; }
    }

    public static int GetPref(string name, int def)
    {
        try
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(PrefKey, false))
            {
                object v = k == null ? null : k.GetValue(name);
                return v is int ? (int)v : def;
            }
        }
        catch { return def; }
    }

    public static void SetPref(string name, int v)
    {
        try { using (RegistryKey k = Registry.CurrentUser.CreateSubKey(PrefKey)) { k.SetValue(name, v); } } catch { }
    }

    public static bool AutoStartEnabled()
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey, false))
        {
            return k != null && (k.GetValue(RunName) != null || k.GetValue(OldRunName) != null);
        }
    }

    public static void SetAutoStart(bool on) { SetAutoStart(on, Application.ExecutablePath); }

    public static void SetAutoStart(bool on, string exe)
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey, true))
        {
            if (k == null) return;
            k.DeleteValue(OldRunName, false);
            if (on) k.SetValue(RunName, "\"" + exe + "\"");
            else k.DeleteValue(RunName, false);
        }
    }

    public static void MigrateOldAutoStart()
    {
        using (RegistryKey rk = Registry.CurrentUser.OpenSubKey(RunKey, false))
        {
            if (rk != null && rk.GetValue(OldRunName) != null) SetAutoStart(true);
        }
    }

    public static string RuntimeVersion()
    {
        string[] keys = new string[] {
            @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
            @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
            @"HKEY_CURRENT_USER\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" };
        foreach (string k in keys)
        {
            try
            {
                string v = Registry.GetValue(k, "pv", null) as string;
                if (!string.IsNullOrEmpty(v) && v != "0.0.0.0") return v;
            }
            catch { }
        }
        return null;
    }

    public static void AskInstallWebView2()
    {
        if (MessageBox.Show("显示桌面报纸需要微软的 WebView2 组件（免费，Windows 11 一般自带）。\n点「确定」打开微软官网下载页，选「常青版引导程序」安装，装好后再双击本程序一次。", AppName, MessageBoxButtons.OKCancel, MessageBoxIcon.Information) == DialogResult.OK)
        {
            try { Process.Start(WebView2Page); } catch { }
        }
    }

    public static string Arch()
    {
        if (IntPtr.Size == 4) return "win-x86";
        string a = Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") ?? "";
        return a.Equals("ARM64", StringComparison.OrdinalIgnoreCase) ? "win-arm64" : "win-x64";
    }

    static void ExtractFile(string res, string target)
    {
        using (Stream rs = Assembly.GetExecutingAssembly().GetManifestResourceStream(res))
        {
            if (rs == null) throw new FileNotFoundException(res);
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            using (FileStream fs = File.Create(target)) rs.CopyTo(fs);
        }
    }

    static int ExtractResource(string name, string dir)
    {
        int failed = 0;
        using (Stream rs = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (rs == null) return -1;
            using (ZipArchive z = new ZipArchive(rs, ZipArchiveMode.Read))
            {
                string root = Path.GetFullPath(dir) + Path.DirectorySeparatorChar;
                foreach (ZipArchiveEntry e in z.Entries)
                {
                    if (e.FullName.EndsWith("/")) continue;
                    string target = Path.GetFullPath(Path.Combine(dir, e.FullName.Replace('/', Path.DirectorySeparatorChar)));
                    if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                    try
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        e.ExtractToFile(target, true);
                    }
                    catch { failed++; }
                }
            }
        }
        return failed;
    }

    static string UninstallLocation(string namePart)
    {
        string sub = @"Software\Microsoft\Windows\CurrentVersion\Uninstall";
        string sub32 = @"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";
        RegistryKey[] hives = new RegistryKey[] { Registry.CurrentUser, Registry.LocalMachine, Registry.LocalMachine };
        string[] subs = new string[] { sub, sub, sub32 };
        for (int i = 0; i < hives.Length; i++)
        {
            try
            {
                using (RegistryKey k = hives[i].OpenSubKey(subs[i], false))
                {
                    if (k == null) continue;
                    foreach (string n in k.GetSubKeyNames())
                    {
                        using (RegistryKey sk = k.OpenSubKey(n, false))
                        {
                            string dn = sk == null ? null : sk.GetValue("DisplayName") as string;
                            string loc = sk == null ? null : sk.GetValue("InstallLocation") as string;
                            if (dn != null && dn.IndexOf(namePart, StringComparison.OrdinalIgnoreCase) >= 0 && !string.IsNullOrEmpty(loc) && Directory.Exists(loc)) return loc;
                        }
                    }
                }
            }
            catch { }
        }
        return null;
    }

    static bool Running(string procName)
    {
        try { return Process.GetProcessesByName(procName).Length > 0; } catch { return false; }
    }

    static void Launch(string exe, string args)
    {
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(exe, args);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            Process.Start(psi);
        }
        catch { }
    }

    static string LivelyLibrary()
    {
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Lively Wallpaper");
        if (!Directory.Exists(data)) return null;
        string lib = Path.Combine(data, "Library");
        try
        {
            string sj = Path.Combine(data, "Settings.json");
            if (File.Exists(sj))
            {
                Match m = Regex.Match(File.ReadAllText(sj, Encoding.UTF8), "\"WallpaperDir\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
                if (m.Success) lib = m.Groups[1].Value.Replace("\\\\", "\\");
            }
        }
        catch { }
        return Path.Combine(lib, "wallpapers");
    }

    public static bool HasThirdPartyHost()
    {
        return LivelyLibrary() != null || UninstallLocation("Lively Wallpaper") != null || UninstallLocation("Wallpaper Engine") != null
            || Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) != null;
    }

    static bool OldHostCopy()
    {
        try
        {
            string lv = LivelyLibrary();
            if (lv != null && Directory.Exists(Path.Combine(lv, "AI-news-cover"))) return true;
            string we = UninstallLocation("Wallpaper Engine");
            if (we == null)
            {
                string steam = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string;
                if (!string.IsNullOrEmpty(steam)) we = Path.Combine(steam.Replace('/', '\\'), @"steamapps\common\wallpaper_engine");
            }
            return we != null && Directory.Exists(Path.Combine(we, @"projects\myprojects\AI-news-cover"));
        }
        catch { return false; }
    }

    static string InstallLively()
    {
        string wp = LivelyLibrary();
        string exeDir = UninstallLocation("Lively Wallpaper");
        if (wp == null && exeDir == null) return null;
        if (wp == null) return "已找到 Lively，但它还没有运行过。请先打开一次 Lively，再双击本程序一次。";
        string dir = Path.Combine(wp, "AI-news-cover");
        if (ExtractResource("lively.zip", dir) != 0) return "导入 Lively 没有成功。请先退出 Lively，再双击本程序一次。";
        string exe = exeDir == null ? null : Path.Combine(exeDir, "Lively.exe");
        if (exe != null && File.Exists(exe) && Running("Lively"))
        {
            Launch(exe, "setwp --file \"" + dir + "\"");
            return "已导入 Lively，并设为当前壁纸。";
        }
        return "已导入 Lively。打开 Lively，在库里选「AI news cover」即可（没看到的话重启一次 Lively）。";
    }

    static string InstallWE()
    {
        string loc = UninstallLocation("Wallpaper Engine");
        if (loc == null)
        {
            try
            {
                string steam = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string;
                if (!string.IsNullOrEmpty(steam))
                {
                    string cand = Path.Combine(steam.Replace('/', '\\'), @"steamapps\common\wallpaper_engine");
                    if (Directory.Exists(cand)) loc = cand;
                }
            }
            catch { }
        }
        if (loc == null) return null;
        string dir = Path.Combine(loc, @"projects\myprojects\AI-news-cover");
        if (ExtractResource("we.zip", dir) != 0) return "导入 Wallpaper Engine 没有成功。请先退出 Wallpaper Engine，再双击本程序一次。";
        string exe = Path.Combine(loc, "wallpaper64.exe");
        if (!File.Exists(exe)) exe = Path.Combine(loc, "wallpaper32.exe");
        if (File.Exists(exe) && (Running("wallpaper64") || Running("wallpaper32")))
        {
            Launch(exe, "-control openWallpaper -file \"" + Path.Combine(dir, "project.json") + "\"");
            return "已导入 Wallpaper Engine，并设为当前壁纸。";
        }
        return "已导入 Wallpaper Engine。打开它，在「已安装」里找「AI news cover」即可。";
    }

    public static void ImportToHosts()
    {
        string lively = InstallLively();
        string we = InstallWE();
        if (lively == null && we == null)
        {
            MessageBox.Show("没找到 Lively 或 Wallpaper Engine。不装它们也没关系，桌面上的报纸本来就能用。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        string msg = (lively ?? "") + (lively != null && we != null ? "\n" : "") + (we ?? "");
        msg += "\n\n如果改用它们来显示，可以在托盘菜单里退出本程序，避免两份报纸叠在一起。";
        MessageBox.Show(msg, AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    public static void RunSetup()
    {
        if (RuntimeVersion() == null) { AskInstallWebView2(); return; }

        try
        {
            EventWaitHandle q;
            if (EventWaitHandle.TryOpenExisting(QuitEvent, out q)) { q.Set(); q.Dispose(); }
        }
        catch { }
        string[] names = new string[] { "AI-news-cover", "AI-news-cover-Opener", "AINewsCoverOpener" };
        foreach (string nm in names)
        {
            foreach (Process p in Process.GetProcessesByName(nm))
            {
                try
                {
                    bool mine = nm != "AI-news-cover" || string.Equals(p.MainModule.FileName, InstalledExe, StringComparison.OrdinalIgnoreCase);
                    if (!mine) continue;
                    if (!p.WaitForExit(5000)) { p.Kill(); p.WaitForExit(3000); }
                }
                catch { }
            }
        }

        string err = null;
        for (int attempt = 0; attempt < 5; attempt++)
        {
            try
            {
                Directory.CreateDirectory(InstallDir);
                File.Copy(Application.ExecutablePath, InstalledExe, true);
                ExtractFile("wv2.Core.dll", Path.Combine(InstallDir, "Microsoft.Web.WebView2.Core.dll"));
                foreach (string a in new string[] { "win-x64", "win-arm64", "win-x86" })
                    ExtractFile("wv2." + a + ".WebView2Loader.dll", Path.Combine(InstallDir, "runtimes", a, "WebView2Loader.dll"));
                if (ExtractResource("lively.zip", WebRoot) != 0) throw new IOException("网页文件没有写完整");
                err = null;
                break;
            }
            catch (Exception ex) { err = ex.Message; Thread.Sleep(1000); }
        }
        if (err != null)
        {
            MessageBox.Show("没有装好：" + err + "\n请稍等几秒再双击本程序一次。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        if (GetPref("AutoStartSeen", 0) == 0 || AutoStartEnabled()) SetAutoStart(true, InstalledExe);
        SetPref("AutoStartSeen", 1);

        bool ok;
        using (EventWaitHandle ready = new EventWaitHandle(false, EventResetMode.ManualReset, ReadyEvent))
        {
            try { Process.Start(InstalledExe); }
            catch (Exception ex) { MessageBox.Show("没有启动成功：" + ex.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Warning); return; }
            ok = ready.WaitOne(30000);
        }
        string dup = OldHostCopy() ? "\n\n这台电脑的 Lively / Wallpaper Engine 里也导入过本壁纸：请在它们里面换成别的壁纸，不然两份报纸叠在一起，点一下会打开两次网页。" : "";
        if (ok) MessageBox.Show("装好了。\n桌面上的报纸可以直接点；屏幕右下角多了一个小图标，右键可以换预设和外观。" + dup, AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
        else MessageBox.Show("装好了，但报纸还没出现在桌面上。稍等一会儿；还不行的话，右键屏幕右下角的小图标选「退出」，再双击一次安装程序。", AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    public static bool Uninstall(WallpaperHost host)
    {
        if (MessageBox.Show("卸载 AI news cover？\n（如果导入过 Lively / Wallpaper Engine，那边的壁纸请在它们里面删除。）", AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return false;
        try
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey, true))
            {
                if (k != null) { k.DeleteValue(RunName, false); k.DeleteValue(OldRunName, false); }
            }
            try { Registry.CurrentUser.DeleteSubKeyTree(PrefKey, false); } catch { }
            try { if (host != null) host.Stop(); } catch { }
            string cmd = "/c for /l %i in (1,1,10) do (ping 127.0.0.1 -n 3 >nul & rmdir /s /q \"" + InstallDir + "\" 2>nul & if not exist \"" + InstallDir + "\" exit)";
            ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", cmd);
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            Process.Start(psi);
        }
        catch { }
        return true;
    }
}
