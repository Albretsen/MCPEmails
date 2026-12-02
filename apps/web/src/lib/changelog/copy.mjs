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
        'Everything that has shipped in MCPEmails, newest first: new capabilities, provider fixes, and billing and pricing changes, with the date each one went live.',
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
        'Alt som er lansert i MCPEmails, nyeste først: nye funksjoner, rettelser hos e-postleverandører og endringer i pris, med datoen hver enkelt gikk live.',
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
        'Todo lo publicado en MCPEmails, lo más reciente primero: nuevas funciones, correcciones por proveedor y cambios de facturación, con la fecha de cada uno.',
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
        'Tout ce qui a été livré dans MCPEmails, du plus récent au plus ancien : nouvelles fonctions, correctifs par fournisseur et autres changements, datés.',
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
        'MCPEmails 已上线的全部更新，按时间倒序排列：新增功能、各邮箱服务商的修复，以及价格与账单方面的调整，并标注每项更新的上线日期。',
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
        'Alles, was in MCPEmails veröffentlicht wurde, das Neueste zuerst: neue Funktionen, Korrekturen für Anbieter und Änderungen, jeweils mit dem Datum des Starts.',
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
        'Tudo o que já foi lançado no MCPEmails, do mais recente ao mais antigo: novos recursos, correções por provedor e mudanças de cobrança, com a data de cada uma.',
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
        'MCPEmailsでリリースしたすべての変更を新しい順に掲載しています。新機能、プロバイダーごとの修正、料金と請求の変更を、それぞれ公開日とともにまとめています。',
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
        'Tutto ciò che è stato rilasciato in MCPEmails, dal più recente: nuove funzionalità, correzioni per i provider e modifiche a prezzi e fatturazione, con la data di rilascio di ciascuna.',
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
        'MCPEmails에 출시된 모든 변경 사항을 최신순으로 정리했습니다. 새 기능, 이메일 서비스별 수정, 결제 및 요금 변경을 적용된 날짜와 함께 확인하세요.',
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
