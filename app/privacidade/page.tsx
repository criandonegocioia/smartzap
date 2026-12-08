import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Política de Privacidade — SmartZap | Criando Negócio com IA',
  description:
    'Política de Privacidade e instruções de exclusão de dados do canal de atendimento WhatsApp (LGPD).',
}

interface LegalSection {
  id?: string
  title: string
  paragraphs: string[]
}

const SECTIONS: LegalSection[] = [
  {
    title: '1. Quem somos',
    paragraphs: [
      'Esta Política de Privacidade descreve como a Criando Negócio com IA trata dados pessoais no seu canal oficial de atendimento e mensageria via WhatsApp (plataforma SmartZap), operado por equipe humana e assistentes virtuais de IA, em conformidade com a Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018).',
    ],
  },
  {
    title: '2. Dados que coletamos',
    paragraphs: [
      'Coletamos apenas os dados estritamente necessários para identificar o contato e prestar o atendimento solicitado: nome, número de telefone (WhatsApp), identificadores técnicos da conversa na plataforma WhatsApp Business, preferências de opt-in/opt-out e o conteúdo das mensagens e anexos enviados por você no canal.',
    ],
  },
  {
    title: '3. Para que usamos',
    paragraphs: [
      'Utilizamos seus dados para prestar suporte e atendimento, responder dúvidas via equipe humana ou assistente de IA, encaminhar solicitações comerciais ou operacionais e enviar comunicações e templates previamente aprovados pela Meta, sempre respeitando suas preferências de contato.',
    ],
  },
  {
    title: '4. Base legal',
    paragraphs: [
      'O tratamento dos dados pessoais apoia-se na execução de contrato e procedimentos preliminares (art. 7º, V da LGPD), no cumprimento de obrigação legal ou regulatória (art. 7º, II), no legítimo interesse (art. 7º, IX) e no consentimento do titular quando aplicável (art. 7º, I).',
    ],
  },
  {
    title: '5. Com quem compartilhamos',
    paragraphs: [
      'Compartilhamos dados apenas com provedores essenciais à operação do canal: a plataforma WhatsApp Business Cloud API (Meta Platforms), serviços de hospedagem em nuvem, banco de dados e provedores de processamento de linguagem natural quando o atendimento automatizado estiver ativo. Não vendemos nem comercializamos seus dados pessoais.',
    ],
  },
  {
    title: '6. Segurança e retenção',
    paragraphs: [
      'Adotamos medidas técnicas e organizacionais adequadas (criptografia em trânsito, controle de acesso por chaves e segregação de credenciais) para proteger seus dados contra acessos não autorizados. Os registros de conversa são mantidos apenas pelo período necessário ao atendimento e ao cumprimento de obrigações legais.',
    ],
  },
  {
    id: 'exclusao-de-dados',
    title: '7. Seus direitos e exclusão de dados do usuário',
    paragraphs: [
      'Nos termos da LGPD, você pode solicitar a qualquer momento a confirmação de tratamento, acesso, correção, portabilidade, anonimização, revogação de consentimento ou eliminação definitiva dos seus dados pessoais.',
      'Como solicitar a exclusão dos seus dados: envie um e-mail para david@criandonegocioia.com com o assunto "Exclusão de dados — WhatsApp", informando seu nome completo e o número de telefone (com DDD) utilizado nas conversas. Para interromper imediatamente o recebimento de mensagens no canal, você também pode responder "PARAR" ou "CANCELAR" na própria conversa do WhatsApp.',
      'As solicitações de exclusão são verificadas e processadas em até 15 (quinze) dias corridos, ressalvadas as hipóteses legais de guarda obrigatória.',
    ],
  },
  {
    title: '8. Contato',
    paragraphs: [
      'Para exercer seus direitos, solicitar exclusão de dados ou esclarecer dúvidas sobre esta Política de Privacidade, entre em contato pelo e-mail david@criandonegocioia.com ou pelo próprio canal oficial de atendimento no WhatsApp.',
    ],
  },
]

export default function PrivacidadePage() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
        <header className="border-b border-zinc-800 pb-6">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
            SmartZap · Criando Negócio com IA
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Política de Privacidade
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Atualizado em 08/12/2026 · Canal oficial de atendimento via WhatsApp Business.
          </p>
        </header>

        <div className="mt-8 space-y-8">
          {SECTIONS.map((section) => (
            <section
              key={section.title}
              id={section.id}
              className="scroll-mt-8 space-y-3"
            >
              <h2 className="text-lg font-semibold text-white">
                {section.title}
              </h2>
              {section.paragraphs.map((paragraph, idx) => (
                <p
                  key={idx}
                  className="text-sm leading-relaxed text-zinc-300 sm:text-base"
                >
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800 pt-6 text-sm text-zinc-400">
          <span>Contato: david@criandonegocioia.com</span>
          <Link
            href="/termos"
            className="text-emerald-400 transition-colors hover:text-emerald-300 hover:underline"
          >
            Ver Termos de Serviço →
          </Link>
        </footer>
      </div>
    </main>
  )
}
