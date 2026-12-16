export const IDIOMA_PADRAO = 'pt-BR';
export const CHAVE_IDIOMA = 'yfinnance.idioma';
export const IDIOMAS = Object.freeze(['pt-BR', 'en-US']);

export function idiomaValido(valor) {
  return IDIOMAS.includes(valor);
}

export function preferenciaLocal() {
  try {
    const valor = globalThis.localStorage?.getItem(CHAVE_IDIOMA);
    return idiomaValido(valor) ? valor : null;
  } catch {
    return null;
  }
}

let idioma = preferenciaLocal() ?? IDIOMA_PADRAO;

export function idiomaAtual() {
  return idioma;
}

function atualizarDocumento() {
  if (globalThis.document?.documentElement) document.documentElement.lang = idioma;
}
atualizarDocumento();

export function definirIdioma(valor) {
  idioma = idiomaValido(valor) ? valor : IDIOMA_PADRAO;
  try { globalThis.localStorage?.setItem(CHAVE_IDIOMA, idioma); } catch {}
  atualizarDocumento();
  return idioma;
}

/** Mensagens têm frases completas por idioma. Parâmetros são dados, sem tradução. */
export function t(portugues, ingles, valores = {}) {
  const modelo = idioma === 'en-US' ? ingles : portugues;
  return modelo.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (trecho, chave) =>
    Object.hasOwn(valores, chave) ? String(valores[chave]) : trecho);
}

// IDs e nomes originais da semente do plano de contas (tenant/002-semear.sql).
const CATEGORIAS_PADRAO = {
  1: ['Transferência entre contas', 'Internal transfer'],
  2: ['Pagamento de fatura', 'Card bill payment'],
  3: ['Ajuste de saldo', 'Balance adjustment'],
  4: ['Receitas', 'Income'],
  5: ['Salário', 'Salary'],
  6: ['Freelance / PJ', 'Freelance / Contractor'],
  7: ['Rendimentos', 'Investment income'],
  8: ['Reembolso', 'Reimbursement'],
  9: ['Venda', 'Sale'],
  10: ['Presente recebido', 'Gifts received'],
  11: ['Outras receitas', 'Other income'],
  12: ['Moradia', 'Housing'],
  13: ['Aluguel', 'Rent'],
  14: ['Condomínio', 'Condo fees'],
  15: ['IPTU', 'IPTU (Brazilian property tax)'],
  16: ['Energia', 'Electricity'],
  17: ['Água', 'Water'],
  18: ['Gás', 'Gas'],
  19: ['Internet', 'Internet'],
  20: ['Manutenção', 'Home maintenance'],
  21: ['Alimentação', 'Food'],
  22: ['Mercado', 'Groceries'],
  23: ['Padaria / Feira', 'Bakery / Farmers market'],
  24: ['Restaurante', 'Restaurants'],
  25: ['Delivery', 'Food delivery'],
  26: ['Café / Lanche', 'Coffee / Snacks'],
  27: ['Transporte', 'Transportation'],
  28: ['Combustível', 'Fuel'],
  29: ['Transporte público', 'Public transit'],
  30: ['Aplicativo de transporte', 'Rideshare'],
  31: ['Estacionamento', 'Parking'],
  32: ['Manutenção do veículo', 'Vehicle maintenance'],
  33: ['IPVA / Licenciamento', 'IPVA / Vehicle registration'],
  34: ['Seguro do veículo', 'Vehicle insurance'],
  35: ['Saúde', 'Health'],
  36: ['Plano de saúde', 'Health insurance'],
  37: ['Farmácia', 'Pharmacy'],
  38: ['Consulta / Exame', 'Medical visits / Tests'],
  39: ['Terapia', 'Therapy'],
  40: ['Dentista', 'Dental care'],
  41: ['Pessoais', 'Personal'],
  42: ['Vestuário', 'Clothing'],
  43: ['Cuidados pessoais', 'Personal care'],
  44: ['Presentes', 'Gifts'],
  45: ['Doações', 'Donations'],
  46: ['Lazer', 'Leisure'],
  47: ['Streaming', 'Streaming'],
  48: ['Cinema / Show', 'Movies / Shows'],
  49: ['Viagem', 'Travel'],
  50: ['Hobbies', 'Hobbies'],
  51: ['Bar', 'Bars'],
  52: ['Educação', 'Education'],
  53: ['Assinaturas e software', 'Subscriptions and software'],
  54: ['Serviços e taxas', 'Services and fees'],
  55: ['Impostos', 'Taxes'],
  56: ['Pets', 'Pets'],
  57: ['Não categorizado', 'Uncategorized'],
  58: ['Tarifa bancária', 'Bank fees'],
  59: ['Juros e multa', 'Interest and late fees'],
  60: ['IOF', 'IOF (Brazilian financial transaction tax)'],
  61: ['Anuidade de cartão', 'Card annual fee'],
  62: ['Investimentos', 'Investments'],
};

export function nomeCategoria(id, nomePersistido) {
  const original = CATEGORIAS_PADRAO[Number(id)];
  return original && original[0] === nomePersistido ? t(...original) : nomePersistido;
}

/** Nome exibido de faixas oficiais, mantendo o identificador comercial. */
export function nomePlano(nivel, nome) {
  return nivel === 'basico' && nome === 'Básico' ? t('Básico', 'Basic') : nome;
}

export function seletorIdioma(aoMudar, { rotuloVisivel } = {}) {
  const seletor = document.createElement('fieldset');
  seletor.className = 'seletor-idioma';
  const rotulo = document.createElement('legend');
  rotulo.className = rotuloVisivel ? 'seletor-idioma__rotulo' : 'sr-so-leitor';
  rotulo.textContent = rotuloVisivel ?? t('Idioma', 'Language');
  const opcoes = document.createElement('div');
  opcoes.className = 'seletor-idioma__opcoes';
  for (const [valor, nome] of [['pt-BR', 'Português (Brasil)'], ['en-US', 'English (US)']]) {
    const opcao = document.createElement('label');
    opcao.className = 'seletor-idioma__opcao';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'idioma';
    radio.value = valor;
    radio.checked = valor === idiomaAtual();
    radio.addEventListener('change', () => aoMudar(valor, seletor));
    const texto = document.createElement('span');
    texto.lang = valor;
    texto.textContent = nome;
    opcao.append(radio, texto);
    opcoes.append(opcao);
  }
  seletor.append(rotulo, opcoes);
  return seletor;
}

export function focarSeletorIdioma(raiz) {
  raiz.querySelector('input[name="idioma"]:checked')?.focus();
}

const PERIODOS = {
  day: [['dia', 'dias'], ['day', 'days']],
  week: [['semana', 'semanas'], ['week', 'weeks']],
  month: [['mês', 'meses'], ['month', 'months']],
  year: [['ano', 'anos'], ['year', 'years']],
};

const CICLOS = {
  'month-1': ['Mensal', 'Monthly'],
  'month-3': ['Trimestral', 'Quarterly'],
  'month-6': ['Semestral', 'Semiannual'],
  'year-1': ['Anual', 'Annual'],
};

export function nomeDoCiclo(intervalo, quantidade, nome) {
  const padrao = CICLOS[intervalo + '-' + quantidade];
  return padrao && (nome == null || nome === padrao[0]) ? t(...padrao) : nome;
}

export function periodoDeCobranca(intervalo, quantidade) {
  const dias = PERIODOS[intervalo];
  if (!dias || !Number.isInteger(quantidade) || quantidade < 1) return '';
  const ordem = quantidade === 1 ? 0 : 1;
  const unidade = t(dias[0][ordem], dias[1][ordem]);
  const n = new Intl.NumberFormat(idiomaAtual()).format(quantidade);
  return quantidade === 1 ? t('por {unidade}', 'per {unidade}', { unidade })
    : t('a cada {n} {unidade}', 'every {n} {unidade}', { n, unidade });
}

const TEXTOS_API = new Map([
  ['e-mail ou senha incorretos', 'Incorrect email or password.'],
  ['e-mail ou senha incorretos.', 'Incorrect email or password.'],
  ['informe a senha atual.', 'Enter your current password.'],
  ['já existe uma conta google vinculada.', 'A Google account is already linked.'],
  ['google indisponível neste endereço.', 'Google sign-in is unavailable at this address.'],
  ['idioma inválido', 'Choose a supported language.'],
  ['faça login para alterar o idioma', 'Sign in to change the language.'],
  ['faça login para continuar', 'Sign in to continue.'],
  ['e-mail inválido', 'Enter a valid email address.'],
  ['a senha precisa de pelo menos 10 caracteres', 'Use a password with at least 10 characters.'],
  ['essa senha é um caractere repetido', 'Use a password with more than one repeated character.'],
  ['muitas tentativas; tente de novo em alguns minutos', 'Too many attempts. Try again in a few minutes.'],
  ['esta conta está desativada', 'This account has been deactivated.'],
  ['sessão expirada', 'Your session has expired. Sign in again.'],
  ['sessão inválida', 'Your session is invalid. Sign in again.'],
  ['sessão encerrada por segurança; entre de novo', 'Your session ended for security reasons. Sign in again.'],
  ['sua assinatura ainda não foi confirmada', 'Your subscription is awaiting confirmation.'],
  ['não conseguimos cobrar sua assinatura; atualize o pagamento', 'We could not collect your subscription payment. Update your payment method.'],
  ['sua assinatura foi cancelada', 'Your subscription was canceled.'],
  ['sua assinatura não está ativa', 'Your subscription is inactive.'],
  ['o plano de assinatura está indisponível.', 'The subscription plan is unavailable.'],
  ['selecione um plano disponível.', 'Select an available plan.'],
  ['informe um e-mail válido.', 'Enter a valid email address.'],
  ['confirme seu e-mail antes de continuar para o checkout.', 'Confirm your email before continuing to Checkout.'],
  ['o envio de e-mail está indisponível no momento.', 'Email delivery is currently unavailable.'],
  ['não foi possível enviar o e-mail agora. tente novamente em instantes.', 'Could not send the email. Try again shortly.'],
  ['limite de envios atingido. aguarde antes de pedir outro link.', 'You reached the email request limit. Wait before requesting another link.'],
  ['este link é inválido ou expirou. solicite outro e-mail.', 'This link is invalid or expired. Request another email.'],
  ['o checkout mudou. tente novamente para continuar.', 'Your Checkout changed. Try again to continue.'],
  ['não foi possível abrir o checkout. tente novamente.', 'Could not open Checkout. Try again.'],
  ['reabra o cadastro no navegador em que iniciou o checkout.', 'Open the sign-up page in the browser you used to start Checkout.'],
  ['não foi possível confirmar o checkout desta conta.', 'Could not confirm Checkout for this account.'],
  ['este e-mail já tem uma conta. entre pela opção “já tenho uma conta” ou use outro e-mail no cadastro.', 'This email already has an account. Sign in or use a different email to sign up.'],
  ['o stripe ainda está confirmando a assinatura. tente novamente em instantes.', 'Stripe is still confirming the subscription. Try again shortly.'],
  ['a conta está suspensa. fale com o atendimento.', 'This account is suspended. Contact support.'],
  ['a adesão live está indisponível neste ambiente.', 'Paid subscriptions are unavailable in this environment.'],
  ['somente o titular da conta pode fazer a adesão.', 'Only the account owner can subscribe.'],
  ['o checkout foi concluído. confira a confirmação nesta página.', 'Checkout is complete. Check the confirmation on this page.'],
  ['retome ou encerre o checkout em andamento antes de escolher outro plano.', 'Resume or end the current Checkout before choosing another plan.'],
  ['retome a adesão do plano já escolhido.', 'Resume Checkout for your selected plan.'],
  ['o stripe ainda precisa confirmar esta adesão.', 'Stripe still needs to confirm this subscription.'],
  ['aguardando a confirmação da adesão.', 'Waiting for subscription confirmation.'],
  ['o vínculo com o telegram está disponível no plano plus.', 'Connecting Telegram requires the Plus plan.'],
  ['desvincule o chat atual antes de emitir outro convite', 'Disconnect the current chat before creating another invite.'],
]);

export function erroDaApi(mensagem, status) {
  if (idiomaAtual() !== 'en-US') return mensagem ?? 'HTTP ' + status;
  const traducoes = {
    400: 'Check the information you entered and try again.',
    401: 'Could not sign you in. Check your credentials or sign in again.',
    402: 'Check your subscription status and plan limits.',
    403: 'You do not have permission to do that.',
    404: 'The requested item could not be found.',
    409: 'This request conflicts with your latest data. Check the details and try again.',
    410: 'This item is no longer available.',
    413: 'This file is too large.',
    429: 'Too many requests. Try again in a few minutes.',
  };
  return TEXTOS_API.get(String(mensagem ?? '').trim().toLowerCase()) ?? traducoes[status]
    ?? 'The request could not be completed. Try again shortly.';
}
