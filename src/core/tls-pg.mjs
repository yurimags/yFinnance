import { protecaoHospedadaObrigatoria } from './ambiente-hospedado.mjs';
/** TLS comum ao runtime e às ferramentas. Parâmetros da URL não podem desligá-lo. */
export function opcoesTlsPg(connectionString,{ambiente=process.env}={}) {
  const url=new URL(connectionString);
  if(['host','hostaddr','port'].some(p=>url.searchParams.has(p))) {
    throw new Error('Declare o alvo PostgreSQL no host e na porta da URL, sem sobreposição por parâmetros');
  }
  const obrigatoria=protecaoHospedadaObrigatoria(ambiente);
  const ca=ambiente.YF_PG_CA?.trim();
  if(!ca && obrigatoria)throw new Error('CA PostgreSQL do ambiente hospedado indisponível');
  for(const p of ['ssl','sslmode','sslcert','sslkey','sslrootcert','sslpassword'])url.searchParams.delete(p);
  const loopback=url.hostname==='localhost'||url.hostname==='[::1]'||/^127\./.test(url.hostname);
  return {connectionString:url.href,ssl:ca?{ca,rejectUnauthorized:true}:{rejectUnauthorized:!loopback}};
}
