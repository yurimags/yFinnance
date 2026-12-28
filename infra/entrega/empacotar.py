"""Gera o pacote Linux x64 de uma revisão Git, sem checkout de dados ou scripts npm."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
import urllib.request
import zipfile


# O CDN conserva estes quatro objetos por ambiente. A publicação deve recusar
# qualquer pedido de upload deles. Atualizá-los exige nova entrega do Windows.
PRESERVADOS = {
    "hml": ("available", "yFinnance-HML-Setup-x64.exe",
            "28e3667b96c62eadf6cb5808954a997318fe126e",
            "1a6057238b5d0f7f5a999eafd9b0c70de084c28d",
            "81ac5b0fe4edbe59d6d5fe277269ed6bbda213cd",
            "3bac343277cb970916388ff7f7f06ec8a6146531"),
    "prd": ("production", "yFinnance-Setup-x64.exe",
            "7de8c03e62c95471561c86a809ec8c0df635f014",
            "b9e4931aabaab753b1a695f45db92db9908d17f6",
            "62c3b72b5c725b4ede0400d8d5c85f17264ceee6",
            "a3a88839ed3b12d31eb781cf65d853f8e7c08b58"),
}
CONFIG = "2e3def1a97e245b69bda0817f417b92d1bbda0ba55ded8674378d1d4d3175830"
NATIVO = "node_modules/@napi-rs/canvas-linux-x64-gnu/skia.linux-x64-gnu.node"
FUNCAO = {
    "name": "yfinnance", "runtime": "js", "runtimeVersion": "nodejs22.x",
    "invocationMode": "stream", "priority": 10, "bundler": "none",
    "mainFile": "netlify/functions/yfinnance.mjs", "path": "yfinnance.zip",
    "buildData": {"bootstrapVersion": "2.24.0", "runtimeAPIVersion": 2},
    "routes": [{"pattern": "/api", "literal": "/api", "methods": []},
               {"pattern": "/api/*", "expression": r"^\/api(?:\/(.*))\/?$", "methods": []}],
}


def exigir(condicao, mensagem):
    if not condicao:
        raise ValueError(mensagem)


def registrar(caminho, dados):
    caminho.write_bytes((json.dumps(dados, sort_keys=True, indent=2) + "\n").encode())


def caminho_seguro(nome):
    exigir(re.fullmatch(r"[a-zA-Z0-9@_+./-]+", nome)
           and not {"", ".", "..", ".git", "backups", "chaves"}.intersection(nome.lower().split("/"))
           and not re.search(r"(^|/)\.env|\.(pem|key|pfx|p12|sqlite|sql\.gz)$", nome, re.I),
           "Arquivo não permitido no pacote")


def fontes(sha):
    exigir(re.fullmatch("[0-9a-f]{40}", sha), "Informe o SHA Git completo")
    exigir(subprocess.check_output(["git", "cat-file", "-t", sha]).strip() == b"commit",
           "A revisão deve ser um commit")
    arvore = subprocess.check_output(["git", "ls-tree", "-rz", sha, "--",
                                     "src", "api", "netlify", "package.json",
                                     "package-lock.json", "netlify.toml"])
    arquivos = {}
    entradas = []
    for linha in arvore.rstrip(b"\0").split(b"\0"):
        dados, nome = linha.decode().split("\t", 1)
        modo, tipo, oid = dados.split()
        exigir(tipo == "blob" and modo in ("100644", "100755"), "Link ou submódulo")
        caminho_seguro(nome)
        exigir("/." not in nome, "Arquivo oculto nas fontes")
        if nome.startswith("src/web/"):
            exigir(re.fullmatch(r"[a-zA-Z0-9_./-]+", nome) and ".." not in nome,
                   "Nome de arquivo incompatível com o publicador")
        entradas.append((nome, oid))
    lote = "".join(oid + "\n" for _, oid in entradas).encode()
    blobs = io.BytesIO(subprocess.check_output(["git", "cat-file", "--batch"], input=lote))
    for nome, oid in entradas:
        encontrado, tipo, tamanho = blobs.readline().decode().split()
        exigir(encontrado == oid and tipo == "blob", "Objeto Git divergente")
        arquivos[nome] = blobs.read(int(tamanho))
        exigir(blobs.read(1) == b"\n", "Objeto truncado")
    exigir(hashlib.sha256(arquivos.pop("netlify.toml")).hexdigest() == CONFIG,
           "Revisar manifesto e cabeçalhos após mudança de netlify.toml")
    exigir([n for n in arquivos if n.startswith("netlify/functions/")] == [FUNCAO["mainFile"]],
           "Inventário de funções divergente")
    return arquivos


def baixar(url, integridade):
    exigir(re.fullmatch(r"https://registry\.npmjs\.org/[A-Za-z0-9@_+./-]+\.tgz", url),
           "Registro npm não permitido")
    with urllib.request.urlopen(url, timeout=60) as resposta:
        exigir(resposta.url == url, "Redirecionamento npm inesperado")
        bruto = resposta.read(64 * 1024 * 1024)
    exigir(hashlib.sha512(bruto).digest() == integridade, "Integridade npm divergente")
    return tarfile.open(fileobj=io.BytesIO(bruto), mode="r:gz")


def dependencia(item):
    prefixo, pacote = item
    plataforma = {"os": "linux", "cpu": "x64", "libc": "glibc"}
    if any(k in pacote and v not in pacote[k] for k, v in plataforma.items()):
        exigir(pacote.get("optional"), "Dependência incompatível com Linux")
        return {}
    exigir(prefixo.startswith("node_modules/") and pacote["integrity"].startswith("sha512-"),
           "Entrada do lock inválida")
    saida = {}
    with baixar(pacote["resolved"], base64.b64decode(pacote["integrity"][7:], validate=True)) as tar:
        for entrada in tar:
            if entrada.isdir():
                continue
            exigir(entrada.isfile() and entrada.name.startswith("package/"), "Entrada npm inválida")
            nome = prefixo + "/" + entrada.name[8:]
            if nome.endswith(".map") or re.match(r"node_modules/pdfjs-dist/(build|web|legacy/web|types)/", nome):
                continue
            caminho_seguro(nome)
            exigir(nome not in saida, "Entrada npm duplicada")
            saida[nome] = tar.extractfile(entrada).read()
    return saida


def bootstrap():
    # Mesmo bootstrap usado pelo zip-it-and-ship-it 16.7.0 em 7af9806.
    url = "https://registry.npmjs.org/@netlify/serverless-functions-api/-/serverless-functions-api-2.24.0.tgz"
    with baixar(url, bytes.fromhex("c039839e81d5be00d26533144543ada8e9ecafa4897567360c65ed6454650dabb7bc2f2980e1718de952f16048e13468f13d9e0b28ef0b43f5136d2e2fb554f3")) as tar:
        return {
            "___netlify-bootstrap.mjs": tar.extractfile("package/dist/index.js").read(),
            "___netlify-telemetry.mjs": (
                b"\nvar SERVICE_NAME = undefined;\nvar SERVICE_VERSION = undefined;\n"
                + tar.extractfile("package/dist/telemetry/instrumentation.js").read() + b"\n"),
            "___netlify-metadata.json": b'{"bootstrap_version":"2.24.0","version":1}',
            "___netlify-entry-point.mjs": (
                b"import * as bootstrap from './___netlify-bootstrap.mjs';"
                b"export const handler = bootstrap.getLambdaHandler('./netlify/functions/yfinnance.mjs')"),
        }


def preparar(arquivos):
    lock = json.loads(arquivos.pop("package-lock.json"))
    pacote = json.loads(arquivos["package.json"])
    raiz = lock["packages"].pop("")
    exigir(lock["lockfileVersion"] == 3 and raiz["dependencies"] == pacote["dependencies"],
           "Dependências divergentes")
    for nome, versao in pacote["dependencies"].items():
        exigir(lock["packages"]["node_modules/" + nome]["version"] == versao,
               "O lock deve corresponder à versão exata das dependências diretas")
    with ThreadPoolExecutor(max_workers=5) as pool:
        for deps in pool.map(dependencia, lock["packages"].items()):
            exigir(arquivos.keys().isdisjoint(deps), "Conflito de arquivos")
            arquivos.update(deps)
    exigir([n for n in arquivos if n.endswith(".node")] == [NATIVO], "Binário Linux divergente")
    arquivos.update(bootstrap())


def publicar_estaticos(destino, arquivos, ambiente):
    meta, exe, headers, binario, soma, origem = PRESERVADOS[ambiente]
    url = "/downloads/" + exe
    mapa = {"/_headers": headers, url: binario, url + ".sha256": soma, url + ".proveniencia.json": origem}
    for nome, dados in sorted(arquivos.items()):
        if not nome.startswith("src/web/"):
            continue
        rota = nome[len("src/web"):]
        exigir(not rota.lower().startswith(("/downloads/", "/_headers", "/_redirects"))
               and rota.lower() not in {k.lower() for k in mapa}, "Estático reservado ou duplicado")
        if rota == "/index.html":
            exigir(dados.count(b"</head>") == 1 and b"yf-windows-installer" not in dados,
                   "HTML de origem deve ser neutro")
            marca = f'  <meta name="yf-windows-installer" content="{meta}">\n</head>'
            dados = dados.replace(b"</head>", marca.encode())
        alvo = destino / "public" / rota[1:]
        alvo.parent.mkdir(parents=True, exist_ok=True)
        alvo.write_bytes(dados)
        mapa[rota] = hashlib.sha1(dados).hexdigest()
    exigir("/index.html" in mapa, "HTML ausente")
    return mapa


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sha")
    parser.add_argument("destino", type=Path)
    args = parser.parse_args()
    destino = args.destino.resolve()
    exigir(not destino.exists(), "O diretório de saída deve ser novo")
    arquivos = fontes(args.sha)
    preparar(arquivos)
    destino.mkdir(parents=True)
    caminho = destino / "yfinnance.zip"
    with zipfile.ZipFile(caminho, "x") as zipado:
        for nome, dados in sorted(arquivos.items()):
            entrada = zipfile.ZipInfo(nome, (2026, 1, 1, 0, 0, 0))
            entrada.create_system = 3
            entrada.external_attr = 0o100644 << 16
            zipado.writestr(entrada, dados, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
    registrar(destino / "manifest.json", {"functions": [FUNCAO], "version": 1,
                                         "system": {"arch": "x64", "platform": "linux"}})
    recibo = {"commit": args.sha, "zipSHA256": hashlib.sha256(caminho.read_bytes()).hexdigest(),
              "zipBytes": caminho.stat().st_size}
    for ambiente in PRESERVADOS:
        pasta = destino / ambiente
        mapa = publicar_estaticos(pasta, arquivos, ambiente)
        registrar(pasta / "build.json", dict(recibo, environment=ambiente, public=mapa))
    print(json.dumps(recibo))


if __name__ == "__main__":
    main()
