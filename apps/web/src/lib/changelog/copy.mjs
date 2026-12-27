/**
 * Page chrome for /changelog, in every locale.
 *
 * Deliberately not a next-intl namespace, for the same reason the provider
 * pages keep their copy in src/lib/connect/content: the root layout hands every
 * loaded namespace to NextIntlClientProvider, so anything under `messages/` is
 * serialised into the HTML of every marketing page. This bundle is read on the
 * server by the one page that needs it.
 *
 * Only the chrome is translated. The entries themselves stay in English (see
 * ./entries.mjs) because they are terse notes about a product that ships several
 * times a week, and a stale machine translation of a line about SMTP
 * authentication is worse than the English line.
 *
 * No angle brackets anywhere in here. These strings are rendered as plain text
 * today, but next-intl unescapes a literal `'<'` in development and renders it
 * literally in production, and the cheapest way never to meet that again is to
 * word around it.
 */

const COPY = {
  en: {
    meta: {
      title: 'Changelog',
      description:
        'See new MCPEmails features, improvements and fixes by release date, newest first.',
    },
    eyebrow: 'Changelog',
    title: 'What has shipped',
    lead: 'Every user-visible change, newest first, dated the day it went live. Internal work is left out.',
    kinds: { added: 'New', improved: 'Improved', fixed: 'Fixed', changed: 'Changed' },
    footnote: 'Something missing or broken? Write to',
  },
  nb: {
    meta: {
      title: 'Endringslogg',
      description:
        'Se nye funksjoner, forbedringer og feilrettinger i MCPEmails etter lanseringsdato, med de nyeste først.',
    },
    eyebrow: 'Endringslogg',
    title: 'Dette er lansert',
    lead: 'Alle endringer brukerne merker, nyeste først, datert dagen de gikk live. Internt arbeid er utelatt.',
    kinds: { added: 'Nytt', improved: 'Forbedret', fixed: 'Rettet', changed: 'Endret' },
    footnote: 'Mangler noe, eller er noe ødelagt? Skriv til',
  },
  es: {
    meta: {
      title: 'Novedades',
      description:
        'Consulta las novedades, mejoras y correcciones de MCPEmails por fecha de publicación, de más reciente a más antigua.',
    },
    eyebrow: 'Novedades',
    title: 'Lo que hemos publicado',
    lead: 'Cada cambio visible para el usuario, lo más reciente primero, con la fecha en que se activó. El trabajo interno no aparece.',
    kinds: { added: 'Nuevo', improved: 'Mejorado', fixed: 'Corregido', changed: 'Cambiado' },
    footnote: '¿Falta algo o algo no funciona? Escribe a',
  },
  fr: {
    meta: {
      title: 'Journal des versions',
      description:
        'Retrouvez les nouveautés, améliorations et correctifs de MCPEmails par date de publication, du plus récent au plus ancien.',
    },
    eyebrow: 'Journal des versions',
    title: 'Ce qui a été livré',
    lead: 'Chaque changement visible pour les utilisateurs, du plus récent au plus ancien, daté du jour de sa mise en ligne. Le travail interne est exclu.',
    kinds: { added: 'Nouveau', improved: 'Amélioré', fixed: 'Corrigé', changed: 'Modifié' },
    footnote: 'Il manque quelque chose, ou quelque chose ne marche pas ? Écrivez à',
  },
  zh: {
    meta: {
      title: '更新日志',
      description:
        'MCPEmails 更新日志：所有用户可见的变更，包括新增功能、改进、修复和调整，按时间倒序排列，最新的排在最前。每条的日期都是实际上线的当天，内部工作不列在这里；发现遗漏或问题，可以按页面底部的方式联系我们。',
    },
    eyebrow: '更新日志',
    title: '已经上线的更新',
    lead: '所有用户可见的变更，按时间倒序排列，日期为实际上线当天。内部工作不在此列。',
    kinds: { added: '新增', improved: '改进', fixed: '修复', changed: '调整' },
    footnote: '有遗漏或发现问题？请联系',
  },
  de: {
    meta: {
      title: 'Changelog',
      description:
        'Neue Funktionen, Verbesserungen und Fehlerbehebungen in MCPEmails nach Veröffentlichungsdatum, die neuesten zuerst.',
    },
    eyebrow: 'Changelog',
    title: 'Was neu ist',
    lead: 'Jede für Nutzer sichtbare Änderung, das Neueste zuerst, datiert auf den Tag, an dem sie live ging. Interne Arbeit ist nicht aufgeführt.',
    kinds: { added: 'Neu', improved: 'Verbessert', fixed: 'Behoben', changed: 'Geändert' },
    footnote: 'Fehlt etwas oder funktioniert etwas nicht? Schreiben Sie an',
  },
  pt: {
    meta: {
      title: 'Novidades',
      description:
        'Confira os novos recursos, melhorias e correções do MCPEmails por data de lançamento, dos mais recentes aos mais antigos.',
    },
    eyebrow: 'Novidades',
    title: 'O que já foi lançado',
    lead: 'Cada mudança visível para o usuário, da mais recente à mais antiga, com a data em que entrou no ar. O trabalho interno fica de fora.',
    kinds: { added: 'Novo', improved: 'Melhorado', fixed: 'Corrigido', changed: 'Alterado' },
    footnote: 'Falta algo ou alguma coisa não funciona? Escreva para',
  },
  ja: {
    meta: {
      title: '更新履歴',
      description:
        'MCPEmailsの更新履歴です。新機能、改善点、不具合の修正など、ユーザーに見える変更を公開した日付つきで新しい順に掲載しています。内部的な作業は含まず、各項目には新規、改善、修正、変更のいずれかのラベルを付けています。',
    },
    eyebrow: '更新履歴',
    title: 'リリース済みの変更',
    lead: 'ユーザーに見えるすべての変更を新しい順に、公開した日付つきで掲載しています。内部的な作業は含みません。',
    kinds: { added: '新規', improved: '改善', fixed: '修正', changed: '変更' },
    footnote: '抜けている項目や不具合がありましたら、こちらまでご連絡ください：',
  },
  it: {
    meta: {
      title: 'Novità',
      description:
        'Scopri le nuove funzionalità, le migliorie e le correzioni di MCPEmails in ordine di pubblicazione, dalle più recenti.',
    },
    eyebrow: 'Novità',
    title: 'Che cosa abbiamo rilasciato',
    lead: 'Ogni modifica visibile agli utenti, dalla più recente, con la data in cui è andata online. Il lavoro interno resta fuori.',
    kinds: { added: 'Nuovo', improved: 'Migliorato', fixed: 'Corretto', changed: 'Modificato' },
    footnote: 'Manca qualcosa o qualcosa non funziona? Scrivi a',
  },
  ko: {
    meta: {
      title: '변경 내역',
      description:
        '변경 내역: MCPEmails에서 사용자에게 보이는 새 기능과 개선, 오류 수정을 적용된 날짜와 함께 최신순으로 정리했습니다. 내부 작업은 포함하지 않으며 신규, 개선, 수정, 변경으로 나누어 표시합니다.',
    },
    eyebrow: '변경 내역',
    title: '출시된 변경 사항',
    lead: '사용자에게 보이는 모든 변경 사항을 최신순으로, 적용된 날짜와 함께 정리했습니다. 내부 작업은 포함하지 않습니다.',
    kinds: { added: '신규', improved: '개선', fixed: '수정', changed: '변경' },
    footnote: '빠진 내용이 있거나 문제가 있나요? 다음 주소로 알려 주세요:',
  },
};

/** Chrome copy for a locale, falling back to English for anything unknown. */
export function getChangelogCopy(locale) {
  return COPY[locale] ?? COPY.en;
}
