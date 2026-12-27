/**
 * The routines on the Workflows page: a name, and the prompt a user copies into
 * their AI app.
 *
 * A module next to the page rather than `messages/`, per apps/web/CLAUDE.md:
 * the prompts are long and only this page shows them. The short labels around
 * them are in messages/<locale>/dashboard.json under `workflows`.
 *
 * Not the mail server's own prompt list (WORKFLOW_PROMPTS in
 * supabase/functions/mcp-server/index.ts): that one is served to AI apps in
 * English, and these are written for the person reading the page.
 *
 * STYLE. Straight quotes, no em dashes, no angle brackets. What stands in
 * [square brackets] is for the user to replace: keep the brackets and translate
 * the words inside.
 */

const COPY = {
  en: {
    triage: {
      title: 'Morning inbox triage',
      prompt: 'Run my morning inbox triage. Group unread messages into needs a reply today, FYI / can wait, and likely noise. Do not change anything.',
    },
    brief: {
      title: 'Find and brief',
      prompt: 'Find the answer in my email: [your question]. Cite the sender, subject, and date that support your answer. Do not change anything.',
    },
    followUp: {
      title: 'Follow-up radar',
      prompt: 'Find conversations from the last 14 days where I owe someone a reply or they owe me one. Explain the evidence and rank by urgency. Do not change anything.',
    },
    decisions: {
      title: 'Decision tracker',
      prompt: 'Find recent emails containing decisions, commitments, owners, or deadlines. Give me a concise action list with evidence. Do not change anything.',
    },
    drafts: {
      title: 'Prepare reply drafts',
      prompt: 'Identify emails that need a reply and propose concise draft responses. Show each proposed recipient and summary before creating a draft. Never send.',
    },
    cleanup: {
      title: 'Clean up safely',
      prompt: 'Propose a safe organization plan for [receipts/newsletters/etc.]. Show selection criteria and affected count first. Do not change anything until I explicitly confirm.',
    },
    scheduled: {
      title: 'Review scheduled sends',
      prompt: 'Review my pending scheduled sends. Highlight anything stale, ambiguous, or unusually broad. Do not create or cancel anything.',
    },
  },
  nb: {
    triage: {
      title: 'Morgensortering av innboksen',
      prompt: 'Kjør morgensorteringen av innboksen min. Del uleste meldinger inn i: trenger svar i dag, til orientering / kan vente, og sannsynligvis støy. Ikke endre noe.',
    },
    brief: {
      title: 'Finn og oppsummer',
      prompt: 'Finn svaret i e-posten min: [spørsmålet ditt]. Oppgi avsender, emne og dato som underbygger svaret. Ikke endre noe.',
    },
    followUp: {
      title: 'Oppfølgingsradar',
      prompt: 'Finn samtaler fra de siste 14 dagene der jeg skylder noen et svar, eller de skylder meg et. Forklar hva du bygger på, og ranger etter hvor mye det haster. Ikke endre noe.',
    },
    decisions: {
      title: 'Beslutningslogg',
      prompt: 'Finn nylige e-poster med beslutninger, forpliktelser, ansvarlige eller frister. Gi meg en kort handlingsliste med belegg. Ikke endre noe.',
    },
    drafts: {
      title: 'Klargjør svarutkast',
      prompt: 'Finn e-poster som trenger svar, og foreslå korte svarutkast. Vis mottaker og sammendrag for hvert forslag før du oppretter et utkast. Send aldri noe.',
    },
    cleanup: {
      title: 'Rydd trygt',
      prompt: 'Foreslå en trygg plan for å rydde i [kvitteringer, nyhetsbrev osv.]. Vis utvalgskriteriene og hvor mange meldinger det gjelder først. Ikke endre noe før jeg uttrykkelig bekrefter.',
    },
    scheduled: {
      title: 'Gå gjennom planlagte sendinger',
      prompt: 'Gå gjennom de planlagte sendingene mine som venter. Pek på alt som er utdatert, uklart eller uvanlig bredt. Ikke opprett eller avbryt noe.',
    },
  },
  es: {
    triage: {
      title: 'Triaje matinal del correo',
      prompt: 'Haz mi triaje matinal del correo. Agrupa los mensajes no leídos en: hay que responder hoy, informativos que pueden esperar y probable ruido. No cambies nada.',
    },
    brief: {
      title: 'Buscar y resumir',
      prompt: 'Busca la respuesta en mi correo: [tu pregunta]. Cita el remitente, el asunto y la fecha que respaldan tu respuesta. No cambies nada.',
    },
    followUp: {
      title: 'Radar de seguimiento',
      prompt: 'Busca conversaciones de los últimos 14 días en las que debo una respuesta a alguien o alguien me la debe a mí. Explica en qué te basas y ordénalas por urgencia. No cambies nada.',
    },
    decisions: {
      title: 'Registro de decisiones',
      prompt: 'Busca correos recientes con decisiones, compromisos, responsables o plazos. Dame una lista breve de acciones con sus pruebas. No cambies nada.',
    },
    drafts: {
      title: 'Preparar borradores de respuesta',
      prompt: 'Identifica los correos que necesitan respuesta y propón borradores breves. Muéstrame el destinatario y un resumen de cada propuesta antes de crear un borrador. No envíes nada nunca.',
    },
    cleanup: {
      title: 'Limpiar con seguridad',
      prompt: 'Propón un plan seguro para organizar [recibos, boletines, etc.]. Muestra primero los criterios de selección y cuántos mensajes se verían afectados. No cambies nada hasta que yo lo confirme expresamente.',
    },
    scheduled: {
      title: 'Revisar envíos programados',
      prompt: 'Revisa mis envíos programados pendientes. Señala todo lo que esté desfasado, sea ambiguo o tenga un alcance inusualmente amplio. No crees ni canceles nada.',
    },
  },
  fr: {
    triage: {
      title: 'Tri matinal de la boîte',
      prompt: "Fais mon tri matinal de la boîte de réception. Regroupe les messages non lus en trois catégories : réponse nécessaire aujourd'hui, pour information et peut attendre, probablement sans intérêt. Ne modifie rien.",
    },
    brief: {
      title: 'Trouver et résumer',
      prompt: "Trouve la réponse dans mes e-mails : [votre question]. Cite l'expéditeur, l'objet et la date qui appuient ta réponse. Ne modifie rien.",
    },
    followUp: {
      title: 'Radar de relances',
      prompt: "Trouve les conversations des 14 derniers jours où je dois une réponse à quelqu'un ou où quelqu'un m'en doit une. Explique sur quoi tu t'appuies et classe par urgence. Ne modifie rien.",
    },
    decisions: {
      title: 'Suivi des décisions',
      prompt: "Trouve les e-mails récents qui contiennent des décisions, des engagements, des responsables ou des échéances. Donne-moi une liste d'actions concise, avec les éléments à l'appui. Ne modifie rien.",
    },
    drafts: {
      title: 'Préparer des brouillons de réponse',
      prompt: "Repère les e-mails qui attendent une réponse et propose des brouillons concis. Montre-moi le destinataire et un résumé de chaque proposition avant de créer un brouillon. N'envoie jamais rien.",
    },
    cleanup: {
      title: 'Nettoyer sans risque',
      prompt: "Propose un plan de rangement sûr pour [reçus, newsletters, etc.]. Montre d'abord les critères de sélection et le nombre de messages concernés. Ne modifie rien tant que je n'ai pas confirmé explicitement.",
    },
    scheduled: {
      title: 'Vérifier les envois programmés',
      prompt: "Passe en revue mes envois programmés en attente. Signale tout ce qui est périmé, ambigu ou d'une portée anormalement large. Ne crée et n'annule rien.",
    },
  },
  de: {
    triage: {
      title: 'Posteingang am Morgen sichten',
      prompt: 'Sichte meinen Posteingang für heute Morgen. Teile ungelesene Nachrichten in drei Gruppen: heute beantworten, nur zur Info / kann warten, vermutlich unwichtig. Ändere nichts.',
    },
    brief: {
      title: 'Finden und zusammenfassen',
      prompt: 'Finde die Antwort in meinen E-Mails: [Ihre Frage]. Nenne Absender, Betreff und Datum, die deine Antwort belegen. Ändere nichts.',
    },
    followUp: {
      title: 'Nachfass-Radar',
      prompt: 'Finde Unterhaltungen aus den letzten 14 Tagen, in denen ich jemandem eine Antwort schulde oder jemand mir. Erkläre, woran du das erkennst, und ordne nach Dringlichkeit. Ändere nichts.',
    },
    decisions: {
      title: 'Entscheidungen im Blick',
      prompt: 'Finde aktuelle E-Mails mit Entscheidungen, Zusagen, Zuständigen oder Fristen. Gib mir eine knappe Aufgabenliste mit Belegen. Ändere nichts.',
    },
    drafts: {
      title: 'Antwortentwürfe vorbereiten',
      prompt: 'Finde E-Mails, die eine Antwort brauchen, und schlage kurze Antwortentwürfe vor. Zeige mir zu jedem Vorschlag Empfänger und Zusammenfassung, bevor du einen Entwurf anlegst. Sende nie etwas.',
    },
    cleanup: {
      title: 'Sicher aufräumen',
      prompt: 'Schlage einen sicheren Plan zum Ordnen von [Belegen, Newslettern usw.] vor. Zeige zuerst die Auswahlkriterien und wie viele Nachrichten betroffen sind. Ändere nichts, bevor ich ausdrücklich zustimme.',
    },
    scheduled: {
      title: 'Geplante Sendungen prüfen',
      prompt: 'Prüfe meine noch ausstehenden geplanten Sendungen. Weise auf alles hin, was veraltet, unklar oder ungewöhnlich breit angelegt ist. Lege nichts an und brich nichts ab.',
    },
  },
  pt: {
    triage: {
      title: 'Triagem matinal da caixa de entrada',
      prompt: 'Faça a triagem matinal da minha caixa de entrada. Agrupe as mensagens não lidas em: precisa de resposta hoje, só para saber / pode esperar e provável ruído. Não altere nada.',
    },
    brief: {
      title: 'Encontrar e resumir',
      prompt: 'Encontre a resposta nos meus e-mails: [sua pergunta]. Cite o remetente, o assunto e a data que sustentam a resposta. Não altere nada.',
    },
    followUp: {
      title: 'Radar de pendências',
      prompt: 'Encontre conversas dos últimos 14 dias em que eu devo uma resposta a alguém ou alguém me deve uma. Explique em que você se baseou e ordene por urgência. Não altere nada.',
    },
    decisions: {
      title: 'Registro de decisões',
      prompt: 'Encontre e-mails recentes com decisões, compromissos, responsáveis ou prazos. Me dê uma lista de ações concisa, com as evidências. Não altere nada.',
    },
    drafts: {
      title: 'Preparar rascunhos de resposta',
      prompt: 'Identifique os e-mails que precisam de resposta e proponha rascunhos concisos. Mostre o destinatário e um resumo de cada proposta antes de criar um rascunho. Nunca envie nada.',
    },
    cleanup: {
      title: 'Limpar com segurança',
      prompt: 'Proponha um plano seguro para organizar [recibos, newsletters etc.]. Mostre primeiro os critérios de seleção e quantas mensagens seriam afetadas. Não altere nada até eu confirmar expressamente.',
    },
    scheduled: {
      title: 'Revisar envios agendados',
      prompt: 'Revise meus envios agendados pendentes. Aponte tudo o que estiver desatualizado, ambíguo ou com alcance anormalmente amplo. Não crie nem cancele nada.',
    },
  },
  ja: {
    triage: {
      title: '朝の受信トレイ仕分け',
      prompt: '朝の受信トレイの仕分けをしてください。未読メールを「今日中に返信が必要」「参考まで・後でよい」「おそらく不要」の3つに分けてください。何も変更しないでください。',
    },
    brief: {
      title: '探して要約',
      prompt: '私のメールから答えを探してください：[あなたの質問]。根拠となるメールの送信者、件名、日付を示してください。何も変更しないでください。',
    },
    followUp: {
      title: 'フォローアップレーダー',
      prompt: '過去14日間のやり取りから、私が返信していないもの、または相手からの返信が来ていないものを探してください。根拠を説明し、緊急度の高い順に並べてください。何も変更しないでください。',
    },
    decisions: {
      title: '決定事項トラッカー',
      prompt: '決定事項、約束、担当者、期限が書かれた最近のメールを探してください。根拠を添えて、簡潔なアクションリストにまとめてください。何も変更しないでください。',
    },
    drafts: {
      title: '返信の下書きを準備',
      prompt: '返信が必要なメールを見つけて、簡潔な返信案を提案してください。下書きを作成する前に、それぞれの宛先と要約を見せてください。送信は絶対にしないでください。',
    },
    cleanup: {
      title: '安全に整理',
      prompt: '[領収書、ニュースレターなど]を整理する安全な計画を提案してください。まず選定条件と対象件数を示してください。私がはっきり確認するまで、何も変更しないでください。',
    },
    scheduled: {
      title: '予約送信の確認',
      prompt: '送信待ちの予約メールを確認してください。内容が古いもの、あいまいなもの、範囲が異常に広いものを指摘してください。何も作成・キャンセルしないでください。',
    },
  },
  it: {
    triage: {
      title: 'Smistamento mattutino della posta',
      prompt: 'Fai lo smistamento mattutino della mia posta. Raggruppa i messaggi non letti in: da rispondere oggi, solo per conoscenza e può aspettare, probabile rumore. Non modificare nulla.',
    },
    brief: {
      title: 'Trova e riassumi',
      prompt: 'Trova la risposta nelle mie email: [la tua domanda]. Cita mittente, oggetto e data che sostengono la risposta. Non modificare nulla.',
    },
    followUp: {
      title: 'Radar dei follow-up',
      prompt: 'Trova le conversazioni degli ultimi 14 giorni in cui devo una risposta a qualcuno o qualcuno la deve a me. Spiega su cosa ti basi e ordina per urgenza. Non modificare nulla.',
    },
    decisions: {
      title: 'Registro delle decisioni',
      prompt: 'Trova le email recenti che contengono decisioni, impegni, responsabili o scadenze. Dammi un elenco conciso di azioni con i riferimenti. Non modificare nulla.',
    },
    drafts: {
      title: 'Prepara bozze di risposta',
      prompt: 'Individua le email che richiedono una risposta e proponi bozze concise. Mostrami destinatario e riepilogo di ogni proposta prima di creare una bozza. Non inviare mai nulla.',
    },
    cleanup: {
      title: 'Pulizia in sicurezza',
      prompt: 'Proponi un piano sicuro per riordinare [ricevute, newsletter, ecc.]. Mostra prima i criteri di selezione e quanti messaggi sono coinvolti. Non modificare nulla finché non confermo esplicitamente.',
    },
    scheduled: {
      title: 'Controlla gli invii programmati',
      prompt: 'Controlla i miei invii programmati in attesa. Segnala tutto ciò che è superato, ambiguo o di portata insolitamente ampia. Non creare e non annullare nulla.',
    },
  },
  ko: {
    triage: {
      title: '아침 메일함 분류',
      prompt: '아침 메일함 분류를 해 주세요. 읽지 않은 메일을 오늘 답장해야 할 것, 참고용이라 나중에 봐도 되는 것, 불필요해 보이는 것으로 나눠 주세요. 아무것도 변경하지 마세요.',
    },
    brief: {
      title: '찾아서 요약',
      prompt: '제 이메일에서 답을 찾아 주세요: [질문 입력]. 답의 근거가 되는 보낸 사람, 제목, 날짜를 함께 알려 주세요. 아무것도 변경하지 마세요.',
    },
    followUp: {
      title: '후속 조치 레이더',
      prompt: '최근 14일 동안의 대화 중 제가 답장해야 하거나 상대방이 저에게 답장해야 하는 것을 찾아 주세요. 근거를 설명하고 급한 순서대로 정리해 주세요. 아무것도 변경하지 마세요.',
    },
    decisions: {
      title: '결정 사항 추적',
      prompt: '결정 사항, 약속, 담당자, 마감일이 담긴 최근 이메일을 찾아 주세요. 근거와 함께 간결한 할 일 목록으로 정리해 주세요. 아무것도 변경하지 마세요.',
    },
    drafts: {
      title: '답장 초안 준비',
      prompt: '답장이 필요한 이메일을 찾아 간결한 답장 초안을 제안해 주세요. 초안을 만들기 전에 각 제안의 받는 사람과 요약을 먼저 보여 주세요. 절대 보내지 마세요.',
    },
    cleanup: {
      title: '안전하게 정리',
      prompt: '[영수증, 뉴스레터 등]을 정리할 안전한 계획을 제안해 주세요. 먼저 선택 기준과 영향을 받는 메일 수를 보여 주세요. 제가 명확히 확인하기 전에는 아무것도 변경하지 마세요.',
    },
    scheduled: {
      title: '예약 발송 검토',
      prompt: '대기 중인 예약 발송을 검토해 주세요. 오래되었거나, 모호하거나, 범위가 지나치게 넓은 것을 짚어 주세요. 아무것도 만들거나 취소하지 마세요.',
    },
  },
  zh: {
    triage: {
      title: '早间邮件分拣',
      prompt: '帮我做一次早间邮件分拣。把未读邮件分成三类：今天需要回复的、知道就行可以晚点处理的、多半没用的。不要改动任何邮件。',
    },
    brief: {
      title: '查找并汇总',
      prompt: '在我的邮件里找到这个问题的答案：[你的问题]。列出作为依据的发件人、主题和日期。不要改动任何邮件。',
    },
    followUp: {
      title: '跟进雷达',
      prompt: '找出最近 14 天里我还没回复对方、或者对方还没回复我的往来邮件。说明依据，并按紧急程度排序。不要改动任何邮件。',
    },
    decisions: {
      title: '决策跟踪',
      prompt: '找出最近包含决定、承诺、负责人或截止日期的邮件，整理成一份简明的待办清单，并附上依据。不要改动任何邮件。',
    },
    drafts: {
      title: '准备回复草稿',
      prompt: '找出需要回复的邮件，并给出简短的回复建议。创建草稿前，先让我看每封的收件人和内容摘要。不要发送任何邮件。',
    },
    cleanup: {
      title: '安全清理',
      prompt: '为[收据、订阅邮件等]提出一个稳妥的整理方案。先告诉我筛选条件和会影响多少封邮件。在我明确确认之前，不要改动任何邮件。',
    },
    scheduled: {
      title: '检查定时邮件',
      prompt: '检查我还没发出的定时邮件。指出其中已经过时、意思含糊或范围异常大的。不要创建或取消任何定时邮件。',
    },
  },
};

/** The routines in the order shown, with the access each needs (`workflows.access.<access>`). */
export const WORKFLOW_ROUTINES = [
  { id: 'triage', access: 'readOnly' },
  { id: 'brief', access: 'readOnly' },
  { id: 'followUp', access: 'readOnly' },
  { id: 'decisions', access: 'readOnly' },
  { id: 'drafts', access: 'drafts' },
  { id: 'cleanup', access: 'proposal' },
  { id: 'scheduled', access: 'scheduled' },
];

/** `{ <id>: { title, prompt } }` in the language on screen. */
export function workflowRoutineCopy(locale) {
  return COPY[locale] ?? COPY.en;
}

/** Exported for the tests. */
export { COPY as WORKFLOW_ROUTINE_COPY };
