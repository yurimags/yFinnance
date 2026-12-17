using System;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace YFinnance.Desktop
{
    internal sealed class GoogleReply
    {
        internal static readonly GoogleReply Expired = new GoogleReply(null, null);
        internal readonly string Codigo;
        internal readonly string Verificador;

        internal GoogleReply(string codigo, string verificador)
        {
            Codigo = codigo;
            Verificador = verificador;
        }
    }

    internal static class GoogleLoopback
    {
        private const int MaximumHeaderBytes = 8192;

        internal static Task<GoogleReply> Run(Uri origin, Func<Uri, bool> openBrowser, CancellationToken cancel,
            TimeSpan? timeout = null)
        {
            return Task.Run(() =>
            {
                using (var deadline = new CancellationTokenSource(timeout ?? TimeSpan.FromMinutes(5)))
                using (var stopping = CancellationTokenSource.CreateLinkedTokenSource(cancel, deadline.Token))
                {
                    var reply = Listen(origin, openBrowser, stopping.Token);
                    if (cancel.IsCancellationRequested) return null;
                    if (reply == null && deadline.IsCancellationRequested) return GoogleReply.Expired;
                    return reply;
                }
            }, cancel);
        }

        private static GoogleReply Listen(Uri origin, Func<Uri, bool> openBrowser, CancellationToken cancel)
        {
            string returnId = NewToken();
            string verifier = NewToken();
            string challenge;
            using (var hash = SHA256.Create())
                challenge = Base64Url(hash.ComputeHash(Encoding.ASCII.GetBytes(verifier)));

            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Server.ExclusiveAddressUse = true;
            try
            {
                listener.Start(4);
                int port = ((IPEndPoint)listener.LocalEndpoint).Port;
                string host = "127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture);
                string path = "/yfinnance/google/" + returnId;
                var start = new UriBuilder(origin)
                {
                    Path = "/api/cadastro/google/desktop/iniciar",
                    Query = "porta=" + port.ToString(CultureInfo.InvariantCulture) +
                        "&retorno=" + returnId + "&desafio=" + challenge
                };

                using (cancel.Register(listener.Stop))
                {
                    if (cancel.IsCancellationRequested || !openBrowser(start.Uri)) return null;

                    while (!cancel.IsCancellationRequested)
                    {
                        using (var connection = listener.AcceptTcpClient())
                        using (cancel.Register(connection.Close))
                        {
                            connection.ReceiveTimeout = 2500;
                            connection.SendTimeout = 1500;
                            try
                            {
                                using (var stream = connection.GetStream())
                                {
                                    string query = ReadReturn(stream, host, path);
                                    if (cancel.IsCancellationRequested) return null;
                                    if (query == null)
                                    {
                                        Reply(stream, "404 Not Found", "Página indisponível.");
                                        continue;
                                    }

                                    var reply = query == "erro=1" ? null :
                                        new GoogleReply(query.Substring("codigo=".Length), verifier);
                                    try
                                    {
                                        Reply(stream, "200 OK", reply == null
                                            ? "A entrada não foi concluída. Volte ao yFinnance para tentar de novo."
                                            : "Volte à janela do yFinnance para concluir a entrada.");
                                    }
                                    catch (IOException) { /* The browser can close after delivery. */ }
                                    return reply;
                                }
                            }
                            catch (IOException) { /* Ignore unreadable connections until the deadline. */ }
                            catch (ObjectDisposedException) { /* The deadline can close this connection. */ }
                        }
                    }
                }
            }
            catch (SocketException) { /* Unavailable listener or cancellation. */ }
            catch (ObjectDisposedException) { /* Cancellation can stop the listener. */ }
            finally
            {
                listener.Stop();
            }
            return null;
        }

        private static string ReadReturn(NetworkStream stream, string expectedHost, string expectedPath)
        {
            byte[] buffer = new byte[MaximumHeaderBytes];
            int length = 0;
            int end = -1;
            while (length < buffer.Length && end < 0)
            {
                int count = stream.Read(buffer, length, buffer.Length - length);
                if (count == 0) return null;
                int start = Math.Max(0, length - 3);
                length += count;
                for (int i = start; i + 3 < length; i++)
                {
                    if (buffer[i] == 13 && buffer[i + 1] == 10 && buffer[i + 2] == 13 && buffer[i + 3] == 10)
                    {
                        end = i;
                        break;
                    }
                }
            }
            if (end < 0) return null;

            string[] headers = Encoding.ASCII.GetString(buffer, 0, end).Split(new[] { "\r\n" }, StringSplitOptions.None);
            string[] request = headers[0].Split(' ');
            if (request.Length != 3 || request[0] != "GET" || request[2] != "HTTP/1.1") return null;

            string host = null;
            for (int i = 1; i < headers.Length; i++)
            {
                if (!headers[i].StartsWith("Host:", StringComparison.OrdinalIgnoreCase)) continue;
                if (host != null) return null;
                host = headers[i].Substring(5).Trim();
            }

            string prefix = expectedPath + "?";
            if (!string.Equals(host, expectedHost, StringComparison.OrdinalIgnoreCase) ||
                !request[1].StartsWith(prefix, StringComparison.Ordinal)) return null;
            string query = request[1].Substring(prefix.Length);
            return query == "erro=1" || Regex.IsMatch(query, "\\Acodigo=[A-Za-z0-9_-]{43}\\z", RegexOptions.CultureInvariant)
                ? query : null;
        }

        private static void Reply(NetworkStream stream, string status, string text)
        {
            byte[] body = Encoding.UTF8.GetBytes("<!doctype html><meta charset=utf-8><title>yFinnance</title><p>" + text + "</p>");
            byte[] headers = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: text/html; charset=utf-8\r\n" +
                "Cache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; frame-ancestors 'none'\r\n" +
                "Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\nContent-Length: " +
                body.Length.ToString(CultureInfo.InvariantCulture) + "\r\n\r\n");
            stream.Write(headers, 0, headers.Length);
            stream.Write(body, 0, body.Length);
        }

        private static string NewToken()
        {
            var bytes = new byte[32];
            using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
            return Base64Url(bytes);
        }

        private static string Base64Url(byte[] bytes)
        {
            return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }
    }
}
