using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle(YFinnance.Desktop.DesktopBuild.Title)]
[assembly: AssemblyProduct(YFinnance.Desktop.DesktopBuild.Product)]
[assembly: AssemblyCompany("yFinnance")]
[assembly: AssemblyVersion("0.1.3.0")]
[assembly: AssemblyFileVersion("0.1.3.0")]

namespace YFinnance.Desktop
{
    internal static class DesktopBuild
    {
#if PRODUCAO
        internal const string Origin = "https://yfinnance.ytech.app.br";
        internal const string Title = "yFinnance";
        internal const string Product = "yFinnance Desktop";
        internal const string Profile = "Desktop PRD";
#else
        internal const string Origin = "https://yfinnance-hml.ytech.app.br";
        internal const string Title = "yFinnance HML";
        internal const string Product = "yFinnance Desktop HML";
        internal const string Profile = "Desktop HML";
#endif

        private static readonly string[] ProfileFolders = { "yFinnance", Profile, "WebView2" };

        internal static string ProfilePath(string localAppData)
        {
            return Path.Combine(localAppData, Path.Combine(ProfileFolders));
        }

        internal static bool RemoveProfile(string localAppData)
        {
            if (string.IsNullOrEmpty(localAppData) || !Path.IsPathRooted(localAppData))
                return false;

            try
            {
                string profile = localAppData;
                foreach (string folder in ProfileFolders)
                {
                    profile = Path.Combine(profile, folder);
                    var attributes = File.GetAttributes(profile);
                    if ((attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
                        return false;
                }
                // Directory.Delete remove links internos sem percorrer seus destinos.
                Directory.Delete(profile, true);
                return true;
            }
            catch (FileNotFoundException) { return true; }
            catch (DirectoryNotFoundException) { return true; }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == "--limpar-perfil-desinstalacao")
                return DesktopBuild.RemoveProfile(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)) ? 0 : 1;

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var window = new DesktopWindow())
                Application.Run(window);
            return 0;
        }
    }

    internal sealed class DesktopWindow : Form
    {
        private static readonly Uri Home = new Uri(DesktopBuild.Origin + "/");
        private static readonly string[] BrowserHosts =
        {
            "checkout.stripe.com", "billing.stripe.com", "t.me", "wa.me"
        };
        private readonly CancellationTokenSource lifetime = new CancellationTokenSource();

        private WebView2 web;
        private bool initializing;
        private bool navigationSucceeded;
        private FormWindowState restoredWindowState = FormWindowState.Normal;
        private CancellationTokenSource activeGoogle;

        internal DesktopWindow()
        {
            Text = DesktopBuild.Title;
            Width = 1160;
            Height = 780;
            MinimumSize = new Size(440, 560);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(248, 250, 252);
            Font = new Font("Segoe UI", 10F);
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            ShowStatus("Abrindo o yFinnance…", null);
            Shown += async delegate { await InitializeWebView(); };
            FormClosed += delegate
            {
                CancelGoogle();
                lifetime.Cancel();
                lifetime.Dispose();
            };
        }

        private async Task InitializeWebView()
        {
            if (initializing) return;
            initializing = true;
            ResetWebView();
            ShowStatus("Abrindo o yFinnance…", null);
            try
            {
                var profile = DesktopBuild.ProfilePath(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
                var environment = await CoreWebView2Environment.CreateAsync(null, profile);
                if (IsDisposed) return;
                web = new WebView2 { Dock = DockStyle.Fill, Visible = false };
                Controls.Add(web);
                await web.EnsureCoreWebView2Async(environment);
                if (IsDisposed) return;

                var core = web.CoreWebView2;
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsWebMessageEnabled = true;
                core.NavigationStarting += OnNavigationStarting;
                core.FrameNavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs args)
                {
                    args.Cancel = true;
                };
                core.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs args)
                {
                    args.SavesInProfile = false;
                    args.State = CoreWebView2PermissionState.Deny;
                };
                core.NewWindowRequested += OnNewWindowRequested;
                core.NavigationCompleted += OnNavigationCompleted;
                core.WebMessageReceived += OnWebMessageReceived;
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "if (window === window.top && location.origin === '" + DesktopBuild.Origin + "') {" +
                    "Object.defineProperty(window,'yFinnanceDesktop',{value:true});}");
                if (IsDisposed) return;
                core.Navigate(Home.AbsoluteUri);
            }
            catch (WebView2RuntimeNotFoundException)
            {
                ShowStatus("O Microsoft Edge WebView2 Runtime é necessário para abrir o yFinnance.",
                    new Uri("https://developer.microsoft.com/pt-br/microsoft-edge/webview2/"));
            }
            catch (Exception error)
            {
                if (!(error is InvalidOperationException || error is IOException || error is UnauthorizedAccessException ||
                    error is System.Runtime.InteropServices.COMException)) throw;
                ShowStatus("Não foi possível iniciar a janela do yFinnance. Tente novamente.", Home);
            }
            finally
            {
                initializing = false;
            }
        }

        private static bool ReadHttps(string value, out Uri uri)
        {
            return Uri.TryCreate(value, UriKind.Absolute, out uri) &&
                uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && uri.UserInfo.Length == 0;
        }

        private static bool IsHome(Uri uri)
        {
            return string.Equals(uri.IdnHost, Home.IdnHost, StringComparison.OrdinalIgnoreCase);
        }

        private bool CameFromHome()
        {
            Uri source;
            return ReadHttps(web.CoreWebView2.Source, out source) && IsHome(source);
        }

        private void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs args)
        {
            Uri destination;
            if (ReadHttps(args.Uri, out destination) && IsHome(destination) && !IsSignup(destination))
            {
                CancelGoogle();
                return;
            }

            args.Cancel = true;
            if (destination == null || !CameFromHome()) return;
            if (IsSignup(destination)) StartBrowser(destination);
            else OpenExternal(destination);
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs args)
        {
            args.Handled = true;
            Uri destination;
            if (!CameFromHome() || !ReadHttps(args.Uri, out destination)) return;
            if (IsSignup(destination))
                StartBrowser(destination);
            else if (IsHome(destination))
                web.CoreWebView2.Navigate(destination.AbsoluteUri);
            else
                OpenExternal(destination);
        }

        private async void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            Uri source;
            if (!ReadHttps(args.Source, out source) || !IsHome(source) || !CameFromHome()) return;
            string message;
            try { message = args.TryGetWebMessageAsString(); }
            catch (ArgumentException) { return; }
            catch (System.Runtime.InteropServices.COMException) { return; }

            switch (message)
            {
                case "iniciar-google-desktop":
                    await EnterWithGoogle();
                    break;
                case "cancelar-google-desktop":
                    CancelGoogle();
                    break;
                case "abrir-cadastro-desktop":
                    StartBrowser(new Uri(Home, "?cadastro=1"));
                    break;
                case "gerenciar-google-desktop":
                    StartBrowser(GoogleProfile(source));
                    break;
            }
        }

        private static Uri GoogleProfile(Uri source)
        {
            string tenant = System.Web.HttpUtility.ParseQueryString(source.Query)["conta"];
            if (tenant != null && Regex.IsMatch(tenant, "\\A[a-z0-9-]{1,64}\\z", RegexOptions.CultureInvariant))
                return new Uri(Home, "?conta=" + Uri.EscapeDataString(tenant) + "#/google");
            return Home;
        }

        private static bool IsSignup(Uri uri)
        {
            return uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && uri.UserInfo.Length == 0 &&
                IsHome(uri) && uri.AbsolutePath == "/" && System.Web.HttpUtility.ParseQueryString(uri.Query)["cadastro"] == "1";
        }

        private void CancelGoogle()
        {
            var request = activeGoogle;
            activeGoogle = null;
            if (request != null) request.Cancel();
        }

        private async Task EnterWithGoogle()
        {
            if (activeGoogle != null) return;
            var request = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
            activeGoogle = request;
            var core = web.CoreWebView2;
            try
            {
                var reply = await GoogleLoopback.Run(Home, OpenSystemBrowser, request.Token);
                if (activeGoogle != request || IsDisposed || web == null || web.CoreWebView2 != core || !CameFromHome()) return;
                if (reply != null)
                {
                    if (WindowState == FormWindowState.Minimized)
                        WindowState = restoredWindowState;
                    Activate();
                }
                var serializer = new JavaScriptSerializer();
                string message;
                if (ReferenceEquals(reply, GoogleReply.Expired))
                    message = serializer.Serialize(new { tipo = "google-desktop", erro = true, motivo = "expirado" });
                else if (reply == null)
                    message = serializer.Serialize(new { tipo = "google-desktop", erro = true });
                else
                    message = serializer.Serialize(new { tipo = "google-desktop", codigo = reply.Codigo, verificador = reply.Verificador });
                core.PostWebMessageAsJson(message);
            }
            catch (OperationCanceledException) { /* The app closed. */ }
            catch (InvalidOperationException) { /* The hosted document was disposed. */ }
            catch (System.Runtime.InteropServices.COMException) { /* The hosted document was disposed. */ }
            finally
            {
                if (activeGoogle == request) activeGoogle = null;
                request.Dispose();
            }
        }

        private void OpenExternal(Uri destination)
        {
            Uri validated;
            if (!ReadHttps(destination.AbsoluteUri, out validated)) return;
            if (validated.IdnHost == "accounts.google.com" && validated.AbsolutePath == "/o/oauth2/v2/auth")
            {
                // A versão web sem o protocolo de desktop cria o cookie de correlação na WebView.
                // Reinicie esse fluxo no navegador, com os cookies do próprio navegador.
                StartBrowser(Home);
            }
            else if (Array.IndexOf(BrowserHosts, validated.IdnHost) >= 0)
            {
                StartBrowser(validated);
            }
        }

        private void StartBrowser(Uri destination)
        {
            if (!OpenSystemBrowser(destination))
                MessageBox.Show(this, "Não foi possível abrir o navegador padrão.", DesktopBuild.Title,
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        private static bool OpenSystemBrowser(Uri destination)
        {
            try
            {
                using (Process.Start(new ProcessStartInfo { FileName = destination.AbsoluteUri, UseShellExecute = true })) { }
                return true;
            }
            catch (Win32Exception)
            {
                return false;
            }
        }

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs args)
        {
            if (args.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            navigationSucceeded = args.IsSuccess;
            if (navigationSucceeded)
                ClearStatus();
            else
                ShowStatus("Não foi possível carregar o " + DesktopBuild.Title + ". Confira sua conexão e tente novamente.", Home);
            UpdateWebViewVisibility();
        }

        protected override void OnResize(EventArgs args)
        {
            base.OnResize(args);
            if (WindowState != FormWindowState.Minimized)
                restoredWindowState = WindowState;
            UpdateWebViewVisibility();
        }

        private void UpdateWebViewVisibility()
        {
            // O WebView2 precisa voltar a renderizar quando o formulário sai do estado minimizado.
            if (web != null)
                web.Visible = navigationSucceeded && WindowState != FormWindowState.Minimized;
        }

        private void ResetWebView()
        {
            navigationSucceeded = false;
            if (web == null) return;
            Controls.Remove(web);
            web.Dispose();
            web = null;
        }

        private void ClearStatus()
        {
            var previous = Controls["status"];
            if (previous != null)
            {
                Controls.Remove(previous);
                previous.Dispose();
            }
        }

        private void ShowStatus(string message, Uri alternative)
        {
            ClearStatus();
            var panel = new FlowLayoutPanel
            {
                Name = "status", Dock = DockStyle.Fill, Padding = new Padding(24),
                FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true
            };
            panel.Controls.Add(new Label { Text = message, AutoSize = true, MaximumSize = new Size(380, 0) });
            if (alternative != null)
            {
                var retry = new Button { Text = "Tentar novamente", AutoSize = true };
                retry.Click += async delegate { await InitializeWebView(); };
                panel.Controls.Add(retry);
                var browser = new Button { Text = "Abrir no navegador", AutoSize = true };
                browser.Click += delegate { StartBrowser(alternative); };
                panel.Controls.Add(browser);
            }
            Controls.Add(panel);
        }
    }
}
