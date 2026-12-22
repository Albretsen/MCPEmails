/**
 * Japanese copy for the billing lifecycle emails. Polite です/ます, as the site.
 * Vocabulary follows messages/ja: プラン, 受信トレイ (inbox), サブスクリプション,
 * 請求 (billing), ワークスペース, メール操作 (email actions), 利用枠 (allowance),
 * 休止中 (parked), 一時停止 (pause), 解約 (cancel). The Free plan keeps its name.
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

/** "Personalプラン" / "ご利用のプラン". */
const planOf = (plan: string | null): string => (plan ? `${plan}プラン` : 'ご利用のプラン');

/** "あと25日ほど". */
const daysLeft = (n: number): string => (n <= 1 ? 'あと1日ほど' : n === 7 ? 'あと1週間ほど' : `あと${n}日ほど`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return '今後1か月間';
  if (n === 21) return '今後3週間';
  if (n === 14) return '今後2週間';
  if (n === 7) return '今後1週間';
  return `今後${n}日間`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `月${free.actions}件のメール操作、新規接続は受信トレイ${free.inboxes}件`;

const STOP_QUIETLY =
  'もし利用をやめるつもりだった場合は、何もする必要はなく、返信も不要です。そのままにしておけば、サブスクリプションは自動的に終了します。';
const STOP_PAYING =
  'もし支払いを続けたくない場合は、それでまったく問題ありません。このメールは無視してください。サブスクリプションは自動的に終了します。';
const ONE_APPROVAL = '銀行で1回承認すれば解決します：';

export const ja: BillingCopy = {
  lang: 'ja',

  support: {
    footer: (address) =>
      `内容に誤りがある場合や、今はご都合が悪い場合は、このメールに返信するか、${address} までご連絡ください。1営業日以内に返信します。`,
    cancelFooter:
      '返信はチケット管理の窓口ではなく、担当者に直接届きます。MCPEmailsを開発しているAsgeirが書いています。',
  },

  unsubscribe: {
    reason: 'MCPEmailsのサブスクリプションをご利用いただいていたため、このメールをお送りしています。',
    label: '配信を停止する',
    after: '（停止後はこちらからご連絡しません）。請求やアカウントに関するお知らせには影響しません。',
    separate: '請求やアカウントに関するお知らせは別扱いのため、影響しません。',
  },

  common: {
    colon: '：',
    fullStop: '。',
    nothingDeleted:
      'どちらの場合も、何も削除されません。受信トレイの接続、APIキー、設定はそのまま残り、戻ってきたときはワンクリックで再接続できます。',
    stillRunningToday: 'プランは今日も引き続きご利用いただけます。まだ何も制限されていません。',
    nothingStopped: 'すべて引き続きご利用いただけます',
    whenItCloses: 'サブスクリプションが終了すると',
    updateCard: 'カードを更新する',
    confirmPayment: '支払いを確認する',
    openBilling: '請求ページを開く',
    cancelWithoutSignIn: 'ログインせずに解約することもできます：',
    plan: 'プラン',
    amount: '金額',
    billingResumes: '請求の再開日',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `アカウントはFreeに戻ります。接続済みの受信トレイはそのまま残り（以前からの条件が今後も適用されます）、レート制限は1分あたり${paidRpm}件から${freeRpm}件のリクエストに下がります。`,
    standard: (o) => {
      const from = o.paidInboxes === null ? '無制限' : `${o.paidInboxes}件`;
      const inboxes = `アカウントはFreeに戻ります。エージェントが使える接続済みの受信トレイは${from}から${o.freeInboxes}件に`;
      return o.rate
        ? `${inboxes}なり、レート制限は1分あたり${o.rate.paid}件から${o.rate.free}件のリクエストに下がります。`
        : `${inboxes}なります。`;
    },
  },

  decline: {
    why: '理由',
    bankSaid: (reason) => `銀行からの回答：${reason}。`,
    bankStillSays: (reason) => `銀行からの回答は変わっていません：${reason}。`,
    codes: {
      insufficient_funds: {
        reason: '口座の残高が不足していました',
        fix: '多くの場合、口座に入金すれば、次回の再請求で自動的に決済されます。別のカードを使いたい場合は、こちらから変更できます。',
      },
      expired_card: {
        reason: 'カードの有効期限が切れています',
        fix: '現在有効なカードに差し替える必要があります。1分ほどで完了します。',
      },
      incorrect_cvc: {
        reason: 'セキュリティコードが一致しませんでした',
        fix: 'カード裏面のCVCを確認して、カード情報を入力し直すと解決します。',
      },
      incorrect_number: {
        reason: 'カード番号を確認できませんでした',
        fix: 'カード番号を入力し直すと解決します。',
      },
      invalid_expiry: {
        reason: 'カードの有効期限が一致しませんでした',
        fix: '正しい有効期限でカード情報を入力し直すと解決します。',
      },
      authentication_required: {
        reason: 'ご本人による確認が必要です',
        fix: '銀行がこの請求への承認を求めています。通常は銀行のアプリかSMSで確認が届きます。下のリンクから支払いをやり直すと、その確認が表示されます。',
      },
      card_not_supported: {
        reason: 'このカードは定期課金のサブスクリプションには使えません',
        fix: '別のカード、または別の発行会社のカードであれば利用できます。プリペイドカードやバーチャルカードの一部は、サブスクリプションに対応していません。',
      },
      currency_usd: {
        reason: 'このカードは米ドルでの請求に対応していません',
        fix: '米ドル（USD）に対応したカードであれば利用できます。ほとんどのカードは対応していますが、一部の地域限定カードは対応していません。',
      },
      currency_eur: {
        reason: 'このカードはユーロでの請求に対応していません',
        fix: 'ユーロ（EUR）に対応したカードであれば利用できます。ほとんどのカードは対応していますが、一部の地域限定カードは対応していません。',
      },
      spending_limit: {
        reason: 'カードの利用限度額に達しています',
        fix: '限度額は通常、自動的にリセットされ、次回の再請求で決済されます。別のカードならすぐに利用できます。',
      },
      no_reason: {
        reason: '理由の説明なく拒否されました',
        fix: 'この場合は銀行に問い合わせるのが確実です。こちらでもこれ以上の情報は確認できません。別のカードでも利用できます。',
      },
      try_again: {
        reason: 'しばらくしてからもう一度試す必要があります',
        fix: '次回の再請求で自動的に解決することが多いため、何もしなくて済むかもしれません。',
      },
      unusable_card: {
        reason: 'このカードには今後請求できません',
        fix: '別のカードであれば利用できます。',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'MCPEmailsのお支払いについて、銀行での確認をお願いします',
      title: '銀行でお支払いを確認してください',
      lead: (plan, amount) =>
        amount
          ? `${planOf(plan)}の更新（${amount}）について、決済の前にご本人の承認が必要だと銀行から連絡がありました。カードに問題はありません。`
          : `${planOf(plan)}の更新について、決済の前にご本人の承認が必要だと銀行から連絡がありました。カードに問題はありません。`,
      running:
        'プランは引き続きご利用いただけ、エージェントの機能も何も失われていません。お支払いの確認をお待ちしている間も有料プランのアクセスは維持されるため、今すぐ急ぐ必要はありません。',
      whyHeading: 'ご本人の操作が必要な理由',
      why: '自動の再請求ではお支払いを代わりに確認できないため、今回はご本人による承認が1回必要です。通常は銀行のアプリかSMSで確認が届きます。確認されないままの場合、サブスクリプションは終了します。',
      howHeading: '1分ほどで確認できます',
      how: 'お支払いページを開き、銀行から確認を求められたら承認してください。こちらへのご連絡は不要です。',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: 'MCPEmailsのお支払いは、まだ銀行での承認待ちです',
      title: 'お支払いはまだ承認待ちです',
      lead: (plan, amount) =>
        amount
          ? `3日が経ちましたが、${planOf(plan)}の${amount}のお支払いは、まだ銀行での承認待ちです。`
          : `3日が経ちましたが、${planOf(plan)}の更新は、まだ銀行での承認待ちです。`,
      running:
        'プランは引き続きご利用いただけます。お支払いが保留中の間にアクセスを止めることはありませんが、自動の再請求では代わりに承認することができません。',
      fixLine: '銀行で承認するだけで解決します：',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'MCPEmailsのお支払いが、まだ承認をお待ちしています',
      title: 'お支払いがまだ承認をお待ちしています',
      lead: (plan) =>
        `${planOf(plan)}の更新について、銀行から承認を求められてから1週間が経ちました。自動の再請求では代わりに承認することができず、確認されないままの場合、サブスクリプションは終了します。`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'MCPEmailsのお支払いに関する最後のお知らせ',
    subjectConfirm: '最後のお知らせ：MCPEmailsのお支払いはまだ承認待ちです',
    title: 'お支払いに関する最後のお知らせ',
    lead: (plan, days) =>
      `${planOf(plan)}のカードが拒否された件について、これが最後のお知らせです。再請求は${daysLeft(days)}で終了し、一度も決済されなかった場合、サブスクリプションは終了します。`,
    leadConfirm: (plan, days) =>
      `${planOf(plan)}の更新が銀行での承認待ちになっている件について、これが最後のお知らせです。承認されない場合、サブスクリプションは${daysLeft(days)}で終了します。`,
    fix: 'カードを更新すれば解決し、次回の再請求で自動的に決済されます：',
    fixConfirm: ONE_APPROVAL,
    stop: 'もし利用をやめるつもりだった場合は、何もする必要はありません。そのままにしておけば、サブスクリプションは自動的に終了します。',
  },

  restart: {
    subject: (plan) => (plan ? `MCPEmailsの${plan}プランが終了しました` : 'MCPEmailsのプランが終了しました'),
    title: 'プランが終了しました',
    lead: (plan) =>
      `${plan ? `${plan}プラン` : 'MCPEmailsのプラン'}は、自動の再請求を行ってもカードでのお支払いが完了しなかったため、終了しました。`,
    free: 'アカウントは現在Freeです。そのまま引き続きご利用いただけます。',
    priceKept: (amount, interval) =>
      `プランを再開したい場合は、このリンクから以前と同じ料金（${interval === 'year' ? '年額' : '月額'}${amount}）で再開できます。1分ほどで完了し、別のカードも使えます。`,
    priceKeptNoAmount:
      'プランを再開したい場合は、このリンクから以前と同じ料金で再開できます。1分ほどで完了し、別のカードも使えます。',
    priceShown:
      'プランを再開したい場合は、このリンクから再開できます。料金はお支払い前に決済ページに表示され、別のカードも使えます。',
    noAction: '再開を希望しない場合は、何もする必要はありません。',
    cta: (plan) => (plan ? `${plan}を再開する` : 'プランを再開する'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `MCPEmailsの${plan}プランは${endsOn}に終了します` : `MCPEmailsのプランは${endsOn}に終了します`,
    title: (endsOn) => `プランは${endsOn}に終了します`,
    lead: (plan, endsOn) =>
      `${planOf(plan)}は、ご指定のとおり${endsOn}に終了します。それまでは、今日と同じようにすべてご利用いただけます。`,
    backToFree: 'その後、アカウントはFreeに戻ります。',
    allowance: (actions) => `Freeでは月${actions}件のメール操作をご利用いただけます。`,
    keepText: 'プランを継続する場合は、請求ページでワンクリックするだけで終了の予約を取り消せます：',
    pauseText:
      'または、最長3か月の一時停止に切り替えることもできます。一時停止が終わると、請求は自動的に再開されます：',
    nothingToDo: 'このまま終了してよい場合は、何もする必要はありません。',
    endsOnLabel: '終了日',
    keepCta: 'プランを継続',
    pauseLabel: '代わりに一時停止する',
  },

  usage: {
    counted: (used, cap) => `メール操作${cap}件中${used}件`,
    usedOf: (used, cap) => `${cap}件中${used}件`,
    usedLabel: '使用済み',
    resetsOnLabel: 'リセット日',
    resumesOnLabel: '再開日',
    automationLabel: '自動化',
    unnamedAutomation: '名前のない自動化',
    usedLine: (used, cap, resetsOn) => `使用済み：${cap}件中${used}件。リセット日：${resetsOn}。`,
    keeps: '受信トレイの一覧、ダッシュボード、データには影響しません。何も削除されません。',
    onUsagePage: '件数とリセット日は使用状況ページで確認できます：',
    openUsage: '使用状況を開く',
    onAutomationsPage: 'ルールは自動化ページで確認できます：',
    openAutomations: '自動化を開く',
    upgradeLine: (monthly) => `Personal（月額${monthly}）にすると、月間の上限がなくなります。`,

    warning: {
      subject: (used, cap) => `今月のメール操作を${cap}件中${used}件使用しました`,
      leadControl: (used, cap, resetsOn) =>
        `Freeワークスペースで、今月のメール操作を${cap}件中${used}件使用しました。件数は${resetsOn}にリセットされます。`,
      whatStops: (cap) => `${cap}件に達すると止まること`,
      stops: (cap, resetsOn) =>
        `${cap}件に達すると、リセットされるまでメール操作は受け付けられなくなります。自動化は一時停止し、${resetsOn}に自動的に再開します。`,
      whatDoesNot: '止まらないこと',
      currentCount: '現在の件数は使用状況ページで確認できます：',
      ctaControl: '現在の件数を見る',
      lead: (used, cap, resetsOn) =>
        `Freeワークスペースで、今月のメール操作を${cap}件中${used}件使用しました。${cap}件に達すると、${resetsOn}に件数がリセットされるまでメール操作は受け付けられなくなり、自動化もそれまで一時停止します。`,
      after: (cap, resetsOn) =>
        `何もしない場合、${cap}件まではすべてこれまでどおり動作し、件数は${resetsOn}にリセットされます。何も削除されません。`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `メール操作を${cap}件中${used}件使用しました（${resetsOn}まで一時停止）`,
      leadControl: (used, cap, resetsOn) =>
        `Freeワークスペースで、今月のメール操作を${cap}件中${used}件使用したため、${resetsOn}に件数がリセットされるまでメール操作は受け付けられません。それまでは再試行しても変わりません。`,
      automationsControl: (resetsOn) => `自動化は一時停止しており、${resetsOn}に自動的に再開します。`,
      ctaControl: '使用状況ページを見る',
      lead: (cap, resetsOn) =>
        `Freeワークスペースの今月分のメール操作${cap}件をすべて使用したため、${resetsOn}に件数がリセットされるまでメール操作は受け付けられません。それまでは再試行しても変わりません。`,
      after: (resetsOn) =>
        `そのままお待ちいただくと、メール操作と一時停止中の自動化は${resetsOn}に自動的に再開します。受信トレイの一覧、ダッシュボード、データには影響せず、何も削除されません。`,
    },
    automation: {
      subject: (rule, resetsOn) => `自動化「${rule}」は${resetsOn}まで一時停止しています`,
      title: (resetsOn) => `自動化は${resetsOn}まで一時停止しています`,
      lead: (rule, used, cap, resetsOn) =>
        `ワークスペースが月間の利用枠（メール操作${cap}件中${used}件）に達したため、自動化「${rule}」と、このワークスペースのほかの自動化はすべて一時停止しています。${resetsOn}に自動的に再開します。`,
      keepsControl:
        '何も削除されていません。ルール、その設定、これまでに実行された内容はそのままで、アカウントのほかの部分にも影響はありません。',
      ctaControl: '自動化を見る',
      after: (resetsOn) =>
        `そのままお待ちいただくと、${resetsOn}に自動的に再開します。ルール、その設定、これまでに実行された内容はそのままです。`,
    },

    promote: {
      headingWarning: (cap) => `${cap}件での一時停止を避けるには`,
      heading: '今日から使い続けるには',
      pitchWarning: (monthly, cap) =>
        `Personal（月額${monthly}）にすると月間の上限がなくなるため、${cap}件に達しても何も止まりません。`,
      pitch: (monthly) => `Personal（月額${monthly}）にすると、月間の上限がなくなります。`,
      cta: (monthly) => `Personalにアップグレード（月額${monthly}）`,
      bulletNoCap: 'メール操作の月間上限なし',
      bulletInboxes: (inboxes) => `受信トレイは最大${inboxes}件`,
      bulletCancel: '請求ページからいつでも解約できます',
      yearly: (price, saving) =>
        `年払いをご希望の場合は年額${price}${saving ? `で、月払いより${saving}%お得です` : 'です'}。`,
      payYearly: '年払いにする',
      unsubReason: 'Freeワークスペースが月間の利用枠に近づいた、または達したため、このメールをお送りしています。',
      unsubLabel: 'お得な情報やヒントの配信を停止する',
      unsubAfter: '（利用枠と請求に関するお知らせは、お得な情報を含まない形で引き続き届きます）',
    },
    notice: {
      heading: '選択肢',
      waitWarning: (cap, resetsOn) =>
        `何もしない：${cap}件まではすべてこれまでどおり動作し、件数は${resetsOn}にリセットされます。`,
      waitAutomations: (resetsOn) => `待つ：自動化は${resetsOn}に自動的に再開します。`,
      waitActions: (resetsOn) => `待つ：メール操作は${resetsOn}に自動的に再開します。`,
      paid: (monthly) => `または、Personal（月額${monthly}）で月間の上限を今すぐなくす：`,
      switchLabel: 'Personalに切り替える',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1 ? `自動化「${rule}」が自動的に停止しました` : `${count}件の自動化が自動的に停止しました`,
    title: (count) => (count === 1 ? '自動化が自動的に停止しました' : `${count}件の自動化が自動的に停止しました`),
    lead: (count, rule) =>
      count === 1
        ? `自動化「${rule}」は、実行が5回続けて失敗したため停止しました。新着メールは処理されていません。`
        : `${count}件の自動化が、それぞれ実行が5回続けて失敗したため停止しました。新着メールは処理されていません。`,
    more: (count) => `ほか${count}件`,
    whyHeading: '原因',
    causes: {
      connection: 'AIアプリとの接続が終了しています。AIアプリでMCPEmailsを再接続してください。',
      key: '使用しているAPIキーが無効化されたか、この操作または受信トレイに対する権限がありません。使えるキーを選んでください。',
      inbox: '対象の受信トレイが利用できなくなりました。',
      search: 'メールボックスを検索できませんでした。受信トレイの接続を確認してください。',
      folder: '移動先のフォルダーがメールボックスに見つかりませんでした。',
      settings: '保存済みの設定が無効になりました。編集して保存し直してください。',
      unknown: '何が起きたかは、自動化ページの実行ログで確認できます。',
    },
    restart: () =>
      '原因を解消して自動化ページでオンに戻すまで、停止したままです。削除されたものはなく、ルールと設定はそのまま残っています。',
    cta: '自動化を開く',
  },

  dunning1: {
    subject: 'MCPEmailsのお支払いが完了しませんでした',
    title: 'お支払いが完了しませんでした',
    lead: (plan, amount) =>
      amount
        ? `ご登録のカードが銀行に拒否されたため、${planOf(plan)}の更新（${amount}）のお支払いが完了しませんでした。`
        : `ご登録のカードが銀行に拒否されたため、${planOf(plan)}の更新のお支払いが完了しませんでした。`,
    running:
      'プランは引き続きご利用いただけ、エージェントの機能も何も失われていません。カードへの再請求を行っている間も有料プランのアクセスは維持されるため、今すぐ急ぐ必要はありません。',
    keepsFailingHeading: '決済できない状態が続いた場合',
    keepsFailing: (windowDays) =>
      `カードへの請求は、${retryWindow(windowDays)}自動的に再試行されます。一度も決済されなかった場合、サブスクリプションは終了します。`,
    fixHeading: '1分ほどで解決できます',
    fix: 'カードを更新すると、次回の再請求で自動的に決済されます。こちらへのご連絡は不要です。',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'MCPEmailsアカウントのカードが引き続き拒否されています',
    title: 'カードが引き続き拒否されています',
    lead: (plan, amount) =>
      amount
        ? `3日が経ちましたが、${planOf(plan)}の${amount}のお支払いはまだ完了していません。`
        : `3日が経ちましたが、${planOf(plan)}の更新のお支払いはまだ完了していません。`,
    stillRunning: (days) =>
      `プランは引き続きご利用いただけます。カードへの再請求を行っている間にアクセスを止めることはなく、再請求は${daysLeft(days)}続きます。`,
    fixLine: 'カードを更新するだけで解決し、次回の再請求で自動的に決済されます：',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'MCPEmailsアカウントのお支払いが1週間完了していません',
    title: 'お支払いが1週間完了していません',
    lead: (plan, days) =>
      `${planOf(plan)}のカードが拒否される状態が1週間続いています。再請求は${daysLeft(days)}続き、その後サブスクリプションは終了します。`,
    fixLine: 'カードを更新すれば解決します：',
  },

  closed: {
    subject: 'MCPEmailsのお支払いに関する最後のご連絡',
    title: 'お支払いに関する最後のご連絡',
    lead: (plan) =>
      `${planOf(plan)}のカードが拒否された件について、これが最後のメールです。再請求がすべて終了したため、サブスクリプションは終了します。`,
    restartLine: '引き続きプランをご希望の場合は、このリンクから1分ほどで再開できます：',
    price:
      'もし料金が理由でしたら、返信でお知らせください。小さな会社ですので、フォームではなく直接お話しできます。',
    cta: 'プランを再開する',
  },

  cardExpiry: {
    subjectSoon: 'MCPEmailsにご登録のカードの有効期限が来週切れます',
    subject: 'MCPEmailsアカウントのカードの有効期限が来月切れます',
    titleSoon: 'カードの有効期限が来週切れます',
    title: 'カードの有効期限が来月切れます',
    cardName: (brand, last4) => `${brand}、末尾${last4}`,
    lead: (o) => {
      const card = o.card ? `ご登録のカード（${o.card}）` : 'アカウントにご登録のカード';
      const when = o.expiryMonth ? `の有効期限は${o.expiryMonth}末に切れます` : 'の有効期限がまもなく切れます';
      return `問題は起きていません。${card}${when}。${planOf(o.plan)}はこのカードで更新されます。`;
    },
    nudgeSoon:
      '期限が切れると更新のお支払いが拒否され、その件でメールをお送りすることになります。今回よりも気の重いお知らせになってしまいます。',
    nudge: '今のうちに差し替えておけば、更新はそのまま決済され、この件でこちらからご連絡することはありません。',
    updateHere: 'こちらから更新できます：',
    cardLabel: 'カード',
    expiresLabel: '有効期限',
    renewsAtLabel: '更新時の金額',
  },

  cancel: {
    subject: 'MCPEmailsの解約を受け付けました',
    title: '解約を受け付けました',
    lead: (plan, endsOn) =>
      `${planOf(plan)}を解約しました。${
        endsOn
          ? `お支払い済みの${endsOn}までは引き続きご利用いただけます。`
          : 'お支払い済みの期間が終わるまでは引き続きご利用いただけます。'
      }`,
    parking:
      'プランが終了すると、受信トレイ1件がFreeで引き続き有効になり、残りは削除されずに休止中になります。再度登録すると元に戻ります。',
    withdrawalMaybe: '初回の請求から14日以内であれば、契約を撤回することもでき、その請求額を全額返金します',
    withdrawalInWindow: '初回の請求から14日以内のため、契約を撤回することもでき、その請求額を全額返金します',
    reasonLead: '理由を教えていただける場合は、ワンタップで送信できます：',
    reasonLeadReply: '理由を教えていただける場合は、このメールにそのまま返信してください。',
    replyLine: 'または、このメールにそのまま返信してください。',
    keep: (endsOn) =>
      endsOn
        ? `${endsOn}までに気が変わった場合は、請求ページからワンクリックでプランを継続できます：`
        : '気が変わった場合は、請求ページからワンクリックでプランを継続できます：',
    offerPauseOrSmaller: (smallerPlan) =>
      `少し休みたい、または小さいプランで十分という場合は、請求ページから最長3か月の一時停止、または${smallerPlan}への変更ができます。どちらを選んでも、この解約は取り消されます。`,
    offerPause:
      '少し休みたいだけの場合は、請求ページから最長3か月の一時停止ができます。一時停止を選ぶと、この解約は取り消されます。',
    reasons: {
      too_expensive: '料金が高い',
      not_using_enough: 'あまり使っていない',
      missing_feature: '必要な機能がない',
      reliability: '接続や安定性の問題',
      switched_tool: '別のツールに乗り換えた',
      temporary_need: '一時的に必要だっただけ',
      other: 'その他',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `MCPEmailsのプランは${startsOn}から一時停止します` : 'MCPEmailsのプランを一時停止しました',
    title: 'プランを一時停止しました',
    lead: (plan) => `${planOf(plan)}を一時停止しました。内容は次のとおりです。`,
    replaced: 'この一時停止は予約されていた解約に代わるものなので、一時停止の後もサブスクリプションは継続します。',
    untilStart: (startsOn) =>
      startsOn
        ? `${startsOn}までは何も変わりません。お支払い済みのプランをそのままご利用いただけます。`
        : 'お支払い済みの期間が終わるまでは、何も変わりません。',
    whileHeading: 'プランの一時停止中',
    whileInbox:
      '選択した受信トレイ1件は引き続き有効です。それ以外は削除されずに休止中になり、請求が再開されると元に戻ります。',
    whileAllowance: (actions) =>
      `一時停止の開始日から数えて、Freeの利用枠である月${actions}件のメール操作をご利用いただけます。`,
    whileScheduled: '一時停止の前に予約した送信は、予定どおり送信されます。',
    whileKeys: 'APIキー、接続、設定はすべてそのまま残ります。',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `請求は${resumesOn}に${amount}で自動的に再開されます。3日前にメールでお知らせします。`
        : resumesOn
          ? `請求は${resumesOn}に自動的に再開されます。3日前にメールでお知らせします。`
          : '請求は一時停止の終了時に自動的に再開されます。3日前にメールでお知らせします。',
    options: '請求ページから、いつでも早めの再開、一時停止の延長、解約ができます：',
    pauseStartsLabel: '一時停止の開始日',
    thenBilledLabel: '再開後の請求額',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan ? `MCPEmailsの${plan}プランは${renewsOn}に更新されます` : `MCPEmailsのプランは${renewsOn}に更新されます`,
    title: '年払いプランがまもなく更新されます',
    lead: (plan, renewsOn, amount) =>
      `${planOf(plan)}は年1回の請求で、${renewsOn}に更新されます。当日、ご登録のお支払い方法に${amount}を請求します。`,
    nothing: '継続する場合は、何もする必要はありません。',
    cancelText: (renewsOn) =>
      `更新を希望しない場合は、${renewsOn}より前に請求ページから解約してください。プランはその日まで引き続きご利用いただけます。`,
    monthlyText: (renewsOn) =>
      `月払いに切り替える場合は、${renewsOn}より前に変更してください。変更前に正確な金額を確認できます。`,
    planBilledYearly: (plan) => `${plan}（年払い）`,
    renewsOnLabel: '更新日',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `MCPEmailsのプランは${resumesOn}に再開します` : 'MCPEmailsのプランがまもなく再開します',
    title: 'プランがまもなく再開します',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `一時停止はまもなく終了します。${planOf(plan)}の請求は${resumesOn}に${amount}で再開されます。`
        : resumesOn
          ? `一時停止はまもなく終了します。${planOf(plan)}の請求は${resumesOn}に再開されます。`
          : `一時停止はまもなく終了し、終了時に${planOf(plan)}の請求が再開されます。`,
    nothing: '継続する場合は、何もする必要はありません。プランと休止中の受信トレイは自動的に元に戻ります。',
    options: 'まだ再開したくない場合は、その日より前に請求ページから一時停止の延長または解約ができます：',
  },

  winback14: {
    subject: 'MCPEmailsの設定はそのまま残っています',
    title: '設定はそのまま残っています',
    lead: (plan) => `${planOf(plan)}が終了してから2週間ほどが経ちました。`,
    stillThere:
      '受信トレイの接続、APIキー、設定はすべてアカウントに残っています。何も削除されていないため、設定をやり直すことなく、ワンクリックで再開できます。',
    tellMe:
      'もし必要なことができなかったのであれば、戻ってきていただくことよりも、その理由をぜひ知りたいと思っています。何が足りなかったか、返信で教えてください。',
    cta: '利用を再開する',
  },

  winback30: {
    subject: 'MCPEmailsからの最後のメールです',
    title: 'MCPEmailsからの最後のメールです',
    lead: 'これが最後のメールです。今後は、ご連絡をいただいた場合か、アカウントについてお知らせすべきことが起きた場合を除き、私からご連絡することはありません。',
    stays:
      'アカウントと受信トレイの接続は、Freeプランで無料のままそのまま残ります。有効期限はなく、何もする必要はありません。',
    back: '有料プランに戻りたくなったときは、こちらからいつでも再開できます。うまくいかなかった点を教えていただける場合は、このメールに返信してください。',
    cta: 'プランを見る',
  },

  pass: {
    subjectEnding: (endsOn) => `MCPEmailsのPersonalパスは${endsOn}に終了します`,
    subjectEnded: 'MCPEmailsのPersonalパスが終了しました',
    titleEnding: (endsOn) => `Personalパスは${endsOn}に終了します`,
    titleEnded: 'Personalパスが終了しました',
    leadEnding: (endsOn, free) =>
      `Personalパスは${endsOn}に終了します。その後、このワークスペースはFreeに戻ります（${freeAfterPass(free)}）。受信トレイ、下書き、設定はそのまま残ります。`,
    leadEnded: (endsOn, free) =>
      `Personalパスは${endsOn}に終了し、ワークスペースは現在Freeです（${freeAfterPass(free)}）。受信トレイ、下書き、設定はそのまま残ります。`,
    askEnding: 'Personalを継続する場合は、次のいずれかを選んでください。選ばないかぎり、何も起こりません。',
    askEnded: 'Personalに戻る場合は、次のいずれかを選んでください。この件に関するメールはこれ1通のみです。',
    optionMonthly: (price, firstChargeOn) =>
      `月払いで登録（月${price}${firstChargeOn ? `、初回請求は${firstChargeOn}` : ''}）`,
    optionYearly: (price, firstChargeOn) =>
      `年払い（年${price}${firstChargeOn ? `、初回請求は${firstChargeOn}` : ''}）`,
    optionAgain: (price) => `さらに3か月、${price}の一括払い`,
  },
};
