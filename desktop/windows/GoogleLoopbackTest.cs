using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web;

namespace YFinnance.Desktop
{
    internal static class GoogleLoopbackTest
    {
        private static readonly Uri Home = new Uri("https://yfinnance-hml.ytech.app.br/");

        private static void Main()
        {
            ConferirRetorno();
            ConferirCancelamento();
            ConferirExpiracao();
            Console.WriteLine("OAuth desktop: contrato, retorno único, PKCE, erro, cancelamento, expiração e nova tentativa passaram.");
        }

        private static void ConferirRetorno()
        {
            string codigo = new string('C', 43);
            var browser = new TaskCompletionSource<Uri>();
            var done = GoogleLoopback.Run(Home, uri =>
            {
                browser.SetResult(uri);
                return true;
            }, CancellationToken.None);
            Assert(browser.Task.Wait(5000), "navegador não recebeu a rota de início");
            var start = browser.Task.Result;
            var query = HttpUtility.ParseQueryString(start.Query);
            Assert(start.Scheme == "https" && start.Host == Home.Host &&
                start.AbsolutePath == "/api/cadastro/google/desktop/iniciar", "origem ou rota incorreta");
            int port = int.Parse(query["porta"]);
            string host = "127.0.0.1:" + port;
            string path = "/yfinnance/google/" + query["retorno"];
            Assert(query["retorno"].Length == 43 && query["desafio"].Length == 43, "formato incorreto");
            Assert(Send(port, "localhost:" + port, path + "?codigo=" + codigo) == 404, "Host incorreto aceito");
            Assert(Send(port, host, path + "outro?codigo=" + codigo) == 404, "caminho incorreto aceito");
            Assert(Send(port, host, path + "?codigo=" + codigo + "&erro=1") == 404, "parâmetro duplo aceito");
            Assert(Send(port, host, path + "?codigo=" + codigo) == 200, "retorno legítimo não aceito");
            Assert(done.Wait(10000), "tempo excedido ao receber o retorno");
            Assert(done.Result != null && done.Result.Codigo == codigo && done.Result.Verificador.Length == 43,
                "resposta esperada não foi entregue");
            using (var hash = SHA256.Create())
            {
                string challenge = Convert.ToBase64String(hash.ComputeHash(Encoding.ASCII.GetBytes(done.Result.Verificador)))
                    .TrimEnd('=').Replace('+', '-').Replace('/', '_');
                Assert(challenge == query["desafio"], "PKCE não confere com o verificador");
            }
            AssertClosed(port);

            var browserError = new TaskCompletionSource<Uri>();
            var error = GoogleLoopback.Run(Home, uri =>
            {
                browserError.SetResult(uri);
                return true;
            }, CancellationToken.None);
            Assert(browserError.Task.Wait(5000), "navegador não recebeu a segunda rota de início");
            var errorQuery = HttpUtility.ParseQueryString(browserError.Task.Result.Query);
            int errorPort = int.Parse(errorQuery["porta"]);
            Assert(Send(errorPort, "127.0.0.1:" + errorPort, "/yfinnance/google/" + errorQuery["retorno"] + "?erro=1") == 200,
                "erro do provedor não reconhecido");
            Assert(error.Wait(10000) && error.Result == null, "erro gerou uma resposta de autenticação");
        }

        private static void ConferirCancelamento()
        {
            using (var cancel = new CancellationTokenSource())
            using (var started = new ManualResetEvent(false))
            {
                int port = 0;
                var pending = GoogleLoopback.Run(Home, uri =>
                {
                    port = int.Parse(HttpUtility.ParseQueryString(uri.Query)["porta"]);
                    started.Set();
                    return true;
                }, cancel.Token);
                Assert(started.WaitOne(5000), "listener não abriu");
                cancel.Cancel();
                Assert(pending.Wait(5000) && pending.Result == null, "cancelamento não encerrou o fluxo");
                AssertClosed(port);
            }
        }

        private static void AssertClosed(int port)
        {
            using (var connect = new TcpClient())
            {
                try { connect.Connect(IPAddress.Loopback, port); }
                catch (SocketException) { return; }
            }
            throw new InvalidOperationException("porta permaneceu disponível após encerrar o fluxo");
        }

        private static void ConferirExpiracao()
        {
            int port = 0;
            var expired = GoogleLoopback.Run(Home, uri =>
            {
                port = int.Parse(HttpUtility.ParseQueryString(uri.Query)["porta"]);
                return true;
            }, CancellationToken.None, TimeSpan.FromMilliseconds(300));
            Assert(expired.Wait(5000) && ReferenceEquals(expired.Result, GoogleReply.Expired),
                "prazo vencido não foi distinguido de erro ou cancelamento");
            Assert(port > 0, "listener não iniciou antes de expirar");
            AssertClosed(port);

            var browser = new TaskCompletionSource<Uri>();
            var retry = GoogleLoopback.Run(Home, uri => { browser.SetResult(uri); return true; }, CancellationToken.None);
            Assert(browser.Task.Wait(5000), "nova tentativa não abriu");
            var query = HttpUtility.ParseQueryString(browser.Task.Result.Query);
            int retryPort = int.Parse(query["porta"]);
            string code = new string('R', 43);
            Assert(Send(retryPort, "127.0.0.1:" + retryPort, "/yfinnance/google/" + query["retorno"] + "?codigo=" + code) == 200,
                "nova tentativa não aceitou o próprio retorno");
            Assert(retry.Wait(5000) && retry.Result != null && retry.Result.Codigo == code,
                "retorno da nova tentativa não foi entregue");
        }

        private static int Send(int port, string host, string path)
        {
            using (var client = new TcpClient())
            {
                client.ReceiveTimeout = 3000;
                client.Connect(IPAddress.Loopback, port);
                using (var stream = client.GetStream())
                using (var reader = new StreamReader(stream))
                {
                    byte[] request = Encoding.ASCII.GetBytes("GET " + path + " HTTP/1.1\r\nHost: " + host + "\r\n\r\n");
                    stream.Write(request, 0, request.Length);
                    string result = reader.ReadLine();
                    return int.Parse(result.Split(' ')[1]);
                }
            }
        }

        private static void Assert(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }
    }
}
