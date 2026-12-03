// AI news cover 主程序入口：托盘菜单、WallpaperHost 壁纸生命周期与远程网页静默更新调度。
// 注意：系统自带的 csc 只支持 C# 5。
using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

static class TrayApp
{
    static NotifyIcon tray;
    static WallpaperHost host;
    static bool hostStarted;
    static bool switching;

    static Icon LoadIcon()
    {
        // app.ico 每帧是 PNG 压缩的，.NET Framework 的 Icon 类直接读会乱码：自己解 PNG 帧再缩放到托盘尺寸
        try
        {
            byte[] b;
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
            {
                if (s == null) return SystemIcons.Application;
                MemoryStream ms = new MemoryStream();
                s.CopyTo(ms);
                b = ms.ToArray();
            }
            int want = SystemInformation.SmallIconSize.Width;
            int n = BitConverter.ToUInt16(b, 4), best = -1, bestW = int.MaxValue, maxI = 0, maxW = 0;
            for (int i = 0; i < n; i++)
            {
                int w = b[6 + 16 * i]; if (w == 0) w = 256;
                if (w >= want && w < bestW) { best = i; bestW = w; }
                if (w > maxW) { maxW = w; maxI = i; }
            }
            if (best < 0) best = maxI;
            int size = (int)BitConverter.ToUInt32(b, 6 + 16 * best + 8);
            int off = (int)BitConverter.ToUInt32(b, 6 + 16 * best + 12);
            using (Image src = Image.FromStream(new MemoryStream(b, off, size)))
            using (Bitmap dst = new Bitmap(want, want))
            {
                using (Graphics g = Graphics.FromImage(dst))
                {
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                    g.DrawImage(src, 0, 0, want, want);
                }
                return Icon.FromHandle(dst.GetHicon());
            }
        }
        catch { }
        return SystemIcons.Application;
    }

    static void ApplyPrefsToPage(WallpaperWindow w)
    {
        int theme = Installer.GetPref("Theme", 0);
        string js = "window.livelyPropertyListener && livelyPropertyListener('theme'," + theme + ");";
        try { w.Ctl.CoreWebView2.ExecuteScriptAsync(js); } catch { }
    }

    static async void StartHost()
    {
        if (hostStarted) return;
        if (Installer.RuntimeVersion() == null) { Log.Write("没有 WebView2"); Installer.AskInstallWebView2(); return; }
        hostStarted = true;
        host = new WallpaperHost();
        WebUpdate.InstallDir = Installer.InstallDir;
        host.WebRoot = WebUpdate.ActiveRoot();
        if (host.WebRoot != Installer.WebRoot) Log.Write("网页：用更新过的 " + Path.GetFileName(host.WebRoot));
        host.Paused = OnPaused;
        host.DataDir = Installer.DataDir;
        host.LoaderDir = Path.Combine(Installer.InstallDir, "runtimes", Installer.Arch());
        host.OpenExternalHandler = delegate (string u) { if (LocalServer.Allowed(u)) LocalServer.OpenInBrowser(u); };
        host.PageReady = ApplyPrefsToPage;
        host.Ready = delegate
        {
            try
            {
                EventWaitHandle e;
                if (EventWaitHandle.TryOpenExisting(Installer.ReadyEvent, out e)) { e.Set(); e.Dispose(); }
            }
            catch { }
        };
        for (int attempt = 0; ; attempt++)
        {
            Exception err = null;
            try { await host.Start(); }
            catch (Exception ex) { err = ex; }
            if (err == null) return;
            Log.Write("启动壁纸失败（第 " + (attempt + 1) + " 次）：" + err);
            host.Stop();
            if (attempt >= 3)
            {
                hostStarted = false;
                tray.ShowBalloonTip(8000, Installer.AppName, "桌面报纸没有启动成功：" + err.Message, ToolTipIcon.Warning);
                return;
            }
            await Task.Delay(2000);
        }
    }

    static async void OnPaused()
    {
        if (switching || !WebUpdate.HasPending) return;
        string dir = WebUpdate.TakePending();
        if (dir == null) return;
        switching = true;
        try
        {
            Log.Write("网页更新：报纸暂停中，换到 " + Path.GetFileName(dir));
            await host.SwitchRoot(dir);
        }
        catch (Exception ex) { Log.Write("网页更新：换的时候出错（" + ex.Message + "）"); }
        finally { WebUpdate.Applied(); switching = false; }
    }

    static void StartUpdateChecks()
    {
        int first = 60;
        int.TryParse(Environment.GetEnvironmentVariable("AINC_UPDATE_FIRST") ?? "", out first);
        if (first <= 0) first = 60;
        System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
        t.Interval = first * 1000;
        t.Tick += delegate
        {
            t.Interval = 6 * 3600 * 1000;
            if (host == null) return;
            WebUpdate.Check(WebUpdate.BuildOf(host.WebRoot));
        };
        t.Start();
    }

    static void Exit()
    {
        try { if (host != null) host.Stop(); } catch { }
        tray.Visible = false;
        Application.Exit();
    }

    static void RunApp()
    {
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Log.Path = Path.Combine(Installer.InstallDir, "log.txt");
        Application.ThreadException += delegate (object s, ThreadExceptionEventArgs e) { Log.Write("意外错误：" + e.Exception); };
        SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());

        Installer.MigrateOldAutoStart();

        Thread t = new Thread(LocalServer.Serve);
        t.IsBackground = true;
        t.Start();

        tray = new NotifyIcon();
        tray.Icon = LoadIcon();
        tray.Text = Installer.AppName;
        ContextMenuStrip menu = new ContextMenuStrip();

        ToolStripMenuItem glance = new ToolStripMenuItem("简约版");
        ToolStripMenuItem full = new ToolStripMenuItem("详细版");
        glance.Click += delegate { if (host != null) host.Exec("window.livelyPropertyListener && livelyPropertyListener('preset',0)"); glance.Checked = true; full.Checked = false; };
        full.Click += delegate { if (host != null) host.Exec("window.livelyPropertyListener && livelyPropertyListener('preset',1)"); glance.Checked = false; full.Checked = true; };

        ToolStripMenuItem theme = new ToolStripMenuItem("外观");
        string[] themeNames = new string[] { "跟随系统", "浅色", "深色" };
        for (int i = 0; i < themeNames.Length; i++)
        {
            int idx = i;
            ToolStripMenuItem it = new ToolStripMenuItem(themeNames[i]);
            it.Click += delegate
            {
                Installer.SetPref("Theme", idx);
                if (host != null) host.Exec("window.livelyPropertyListener && livelyPropertyListener('theme'," + idx + ")");
            };
            theme.DropDownItems.Add(it);
        }
        theme.DropDownOpening += delegate
        {
            int cur = Installer.GetPref("Theme", 0);
            for (int i = 0; i < theme.DropDownItems.Count; i++) ((ToolStripMenuItem)theme.DropDownItems[i]).Checked = i == cur;
        };

        ToolStripMenuItem import = new ToolStripMenuItem("导入到 Lively / Wallpaper Engine");
        import.Click += delegate { Installer.ImportToHosts(); };

        ToolStripMenuItem auto = new ToolStripMenuItem("开机启动");
        auto.Click += delegate { Installer.SetAutoStart(!auto.Checked); auto.Checked = Installer.AutoStartEnabled(); };
        ToolStripMenuItem un = new ToolStripMenuItem("卸载");
        un.Click += delegate { if (Installer.Uninstall(host)) { tray.Visible = false; Application.Exit(); } };
        ToolStripMenuItem quit = new ToolStripMenuItem("退出");
        quit.Click += delegate { Exit(); };

        ToolStripMenuItem more = new ToolStripMenuItem("更多");
        more.DropDownItems.Add(auto);
        more.DropDownItems.Add(import);
        more.DropDownItems.Add(un);
        menu.Items.Add(glance);
        menu.Items.Add(full);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(theme);
        menu.Items.Add(more);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(quit);
        menu.Opening += async delegate
        {
            bool vis = hostStarted && host != null;
            glance.Enabled = full.Enabled = theme.Enabled = vis;
            auto.Checked = Installer.AutoStartEnabled();
            import.Visible = Installer.HasThirdPartyHost();
            if (vis)
            {
                string p = await host.Eval("(function(){var s=document.getElementById('stage');return s?s.dataset.preset:null})()");
                bool isFull = p == "\"full\"";
                glance.Checked = !isFull; full.Checked = isFull;
            }
        };
        tray.ContextMenuStrip = menu;
        tray.MouseUp += delegate (object s, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            MethodInfo mi = typeof(NotifyIcon).GetMethod("ShowContextMenu", BindingFlags.Instance | BindingFlags.NonPublic);
            if (mi != null) mi.Invoke(tray, null);
        };
        tray.Visible = true;

        Control invoker = new Control();
        invoker.CreateControl();
        EventWaitHandle quitEv = new EventWaitHandle(false, EventResetMode.AutoReset, Installer.QuitEvent);
        ThreadPool.RegisterWaitForSingleObject(quitEv, delegate { try { invoker.BeginInvoke((Action)Exit); } catch { } }, null, -1, true);

        StartHost();
        StartUpdateChecks();
        Application.Run();
        GC.KeepAlive(quitEv);
        GC.KeepAlive(invoker);
    }

    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        if (!Installer.IsInstalledCopy()) { Installer.RunSetup(); return; }

        bool created;
        Mutex m = new Mutex(true, "AI-news-cover-Opener.Single", out created);
        if (!created) return;
        RunApp();
        GC.KeepAlive(m);
    }
}
