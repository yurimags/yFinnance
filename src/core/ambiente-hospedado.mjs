/** Identifica a plataforma sem confundir contexto de publicação e ambiente financeiro. */
export function ambienteHospedado(env = process.env) {
  const flag = String(env.NETLIFY ?? '').trim();
  const netlify = flag === 'true' || flag === '1';
  if (flag && !netlify) throw new Error('NETLIFY precisa ser true ou 1');
  const vercel = Boolean(env.VERCEL || env.VERCEL_ENV);
  if (netlify && vercel) throw new Error('Plataformas Netlify e Vercel declaradas juntas');
  if (!netlify) {
    if (env.CONTEXT) throw new Error('CONTEXT exige a identificação NETLIFY=true ou 1');
    if (!vercel) return { plataforma: null, ambiente: null };
    const contexto = String(env.VERCEL_ENV ?? '').trim();
    const explicito = env.YF_AMBIENTE !== undefined;
    if (contexto && !['production', 'preview', 'development'].includes(contexto)) {
      throw new Error('VERCEL_ENV precisa ser production, preview ou development');
    }
    const ambiente = explicito ? String(env.YF_AMBIENTE).trim()
      : contexto === 'production' ? 'producao' : contexto ? 'homologacao' : null;
    if (explicito && !['homologacao', 'producao'].includes(ambiente)) {
      throw new Error('YF_AMBIENTE Vercel precisa ser homologacao ou producao');
    }
    if (explicito && !contexto) throw new Error('YF_AMBIENTE Vercel exige VERCEL_ENV definido');
    if (ambiente === 'producao' && contexto !== 'production') {
      throw new Error('YF_AMBIENTE=producao exige VERCEL_ENV=production; previews usam homologacao');
    }
    return { plataforma: 'vercel', ambiente };
  }
  const contexto = String(env.CONTEXT ?? '').trim();
  if (!['production', 'deploy-preview', 'branch-deploy'].includes(contexto)) {
    throw new Error('CONTEXT Netlify precisa ser production, deploy-preview ou branch-deploy');
  }
  const ambiente = String(env.YF_AMBIENTE ?? '').trim();
  if (!['homologacao', 'producao'].includes(ambiente)) {
    throw new Error('YF_AMBIENTE Netlify precisa ser homologacao ou producao explicitamente');
  }
  if (ambiente === 'producao' && contexto !== 'production') {
    throw new Error('YF_AMBIENTE=producao exige CONTEXT=production; previews e branches usam homologacao');
  }
  return { plataforma: 'netlify', ambiente };
}

/** Homologação pública também exige cifra, CA e papéis mínimos na Netlify. */
export function protecaoHospedadaObrigatoria(env = process.env) {
  return ambienteHospedado(env).plataforma === 'netlify' || env.VERCEL_ENV === 'production';
}
