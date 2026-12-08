import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Termos de Serviço — SmartZap | Criando Negócio com IA',
  description:
    'Termos de Serviço do canal de atendimento e mensageria WhatsApp da Criando Negócio com IA.',
}

interface LegalSection {
  title: string
  paragraphs: string[]
}

const SECTIONS: LegalSection[] = [
  {
    title: '1. Objeto e aceitação',
    paragraphs: [
      'Estes Termos de Serviço regem o uso do canal oficial de atendimento e mensageria via WhatsApp da Criando Negócio com IA (plataforma SmartZap), operado por equipe humana e assistentes virtuais de IA. Ao iniciar ou manter uma conversa neste canal, você concorda com estes Termos e com a nossa Política de Privacidade.',
    ],
  },
  {
    title: '2. O que o canal oferece',
    paragraphs: [
      'O canal oferece atendimento ao cliente, suporte técnico ou comercial, envio de notificações transacionais e comunicados por meio de templates aprovados pela Meta. Quando necessário, o atendimento automatizado pode ser transferido para um atendente humano.',
    ],
  },
  {
    title: '3. Uso adequado',
    paragraphs: [
      'Você se compromete a fornecer informações verdadeiras e a utilizar o canal apenas para finalidades lícitas relacionadas ao atendimento ou aos serviços da Criando Negócio com IA. É proibido utilizar o canal para fraude, envio de spam, ofensas, conteúdo ilícito ou tentativas de violar a segurança da plataforma.',
    ],
  },
  {
    title: '4. Assistente virtual e atendimento humano',
    paragraphs: [
      'Nosso assistente virtual auxilia na triagem e resposta rápida às solicitações. Informações comerciais, contratuais ou financeiras relevantes são confirmadas pelos registros oficiais e pela equipe da Criando Negócio com IA; em caso de divergência, prevalece o registro oficial.',
    ],
  },
  {
    title: '5. Disponibilidade e limitações',
    paragraphs: [
      'Empregamos boas práticas para manter o canal continuamente disponível, porém o serviço pode sofrer interrupções temporárias para manutenção ou por indisponibilidades de terceiros — incluindo a infraestrutura da plataforma WhatsApp/Meta e operadoras de telecomunicação.',
    ],
  },
  {
    title: '6. Privacidade e exclusão de dados',
    paragraphs: [
      'O tratamento dos seus dados pessoais segue a nossa Política de Privacidade, em conformidade com a LGPD (Lei nº 13.709/2018). Você pode consultar todas as regras e instruções para remoção dos seus dados na página de Política de Privacidade e na seção de Exclusão de Dados.',
    ],
  },
  {
    title: '7. Alterações',
    paragraphs: [
      'Podemos atualizar estes Termos de Serviço periodicamente para refletir melhorias no atendimento ou exigências legais. A versão vigente será sempre a publicada nesta página com a data de atualização.',
    ],
  },
  {
    title: '8. Contato',
    paragraphs: [
      'Em caso de dúvidas sobre estes Termos de Serviço, entre em contato pelo e-mail david@criandonegocioia.com ou diretamente pelo canal oficial no WhatsApp.',
    ],
  },
]

export default function TermosPage() {
  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
        <header className="border-b border-zinc-800 pb-6">
          <p className="text-xs font-medium uppercase tracking-wider text-emerald-400">
            SmartZap · Criando Negócio com IA
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Termos de Serviço
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Atualizado em 08/12/2026 · Canal oficial de atendimento via WhatsApp Business.
          </p>
        </header>

        <div className="mt-8 space-y-8">
          {SECTIONS.map((section) => (
            <section key={section.title} className="space-y-3">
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
          <Link
            href="/privacidade"
            className="text-emerald-400 transition-colors hover:text-emerald-300 hover:underline"
          >
            ← Política de Privacidade
          </Link>
          <Link
            href="/privacidade#exclusao-de-dados"
            className="text-zinc-300 transition-colors hover:text-white hover:underline"
          >
            Instruções de exclusão de dados
          </Link>
        </footer>
      </div>
    </main>
  )
}
