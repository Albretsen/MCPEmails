/**
 * Copy for the pages someone meets when something is missing or broken:
 * app/not-found.js, app/error.js and app/global-error.js.
 *
 * A module next to the pages rather than a `messages/` namespace, per
 * apps/web/CLAUDE.md. These pages can turn up on any address, the last one even
 * without the root layout, so there is no provider to read messages from, and
 * a whole catalog is too much to load for a page this small. The language is
 * chosen in components/errors/useErrorPageLocale.js. `{email}` becomes the
 * support address, as a link.
 *
 * STYLE. Straight quotes, no em dashes, no angle brackets.
 */

const COPY = {
  en: {
    backToHome: 'Back to home',
    goToDashboard: 'Go to dashboard',
    backToHomepage: 'Back to homepage',
    goToHomepage: 'Go to homepage',
    help: 'Help & support',

    notFoundLabel: 'Error 404',
    notFoundTitle: 'Page not found',
    notFoundBody: 'The page you are looking for does not exist or may have been moved. Check the URL, or use one of the links below to get back on track.',

    errorLabel: 'Error 500',
    errorTitle: 'Something went wrong',
    errorBody: "An unexpected error occurred. This has been noted and we'll look into it. You can try reloading, or head back to the dashboard. If it keeps happening, email {email}.",
    tryAgain: 'Try again',

    criticalTitle: 'Critical error',
    criticalBody: 'A critical error has occurred. Reload the page to try again. If the problem persists, please contact {email}.',
    reload: 'Reload',
  },
  nb: {
    backToHome: 'Tilbake til forsiden',
    goToDashboard: 'Gå til oversikten',
    backToHomepage: 'Tilbake til forsiden',
    goToHomepage: 'Gå til forsiden',
    help: 'Hjelp og kundestøtte',

    notFoundLabel: 'Feil 404',
    notFoundTitle: 'Fant ikke siden',
    notFoundBody: 'Siden du leter etter finnes ikke, eller den kan ha blitt flyttet. Sjekk adressen, eller bruk en av lenkene under for å komme videre.',

    errorLabel: 'Feil 500',
    errorTitle: 'Noe gikk galt',
    errorBody: 'Det oppstod en uventet feil. Den er registrert, og vi ser på den. Du kan laste inn siden på nytt eller gå tilbake til oversikten. Hvis det fortsetter, send en e-post til {email}.',
    tryAgain: 'Prøv igjen',

    criticalTitle: 'Kritisk feil',
    criticalBody: 'Det har oppstått en kritisk feil. Last inn siden på nytt for å prøve igjen. Hvis problemet vedvarer, kontakt {email}.',
    reload: 'Last inn på nytt',
  },
  es: {
    backToHome: 'Volver al inicio',
    goToDashboard: 'Ir al panel',
    backToHomepage: 'Volver a la página de inicio',
    goToHomepage: 'Ir a la página de inicio',
    help: 'Ayuda y soporte',

    notFoundLabel: 'Error 404',
    notFoundTitle: 'Página no encontrada',
    notFoundBody: 'La página que buscas no existe o puede haberse movido. Revisa la URL o usa uno de los enlaces de abajo para seguir.',

    errorLabel: 'Error 500',
    errorTitle: 'Algo salió mal',
    errorBody: 'Se produjo un error inesperado. Ha quedado registrado y lo revisaremos. Puedes recargar la página o volver al panel. Si sigue ocurriendo, escribe a {email}.',
    tryAgain: 'Reintentar',

    criticalTitle: 'Error crítico',
    criticalBody: 'Se produjo un error crítico. Recarga la página para volver a intentarlo. Si el problema continúa, escribe a {email}.',
    reload: 'Recargar',
  },
  fr: {
    backToHome: "Retour à l'accueil",
    goToDashboard: 'Aller au tableau de bord',
    backToHomepage: "Retour à la page d'accueil",
    goToHomepage: "Aller à la page d'accueil",
    help: 'Aide et support',

    notFoundLabel: 'Erreur 404',
    notFoundTitle: 'Page introuvable',
    notFoundBody: "La page que vous cherchez n'existe pas ou a peut-être été déplacée. Vérifiez l'URL, ou utilisez l'un des liens ci-dessous pour continuer.",

    errorLabel: 'Erreur 500',
    errorTitle: 'Une erreur est survenue',
    errorBody: "Une erreur inattendue s'est produite. Elle a été consignée et nous allons l'examiner. Vous pouvez recharger la page ou revenir au tableau de bord. Si cela se reproduit, écrivez à {email}.",
    tryAgain: 'Réessayer',

    criticalTitle: 'Erreur critique',
    criticalBody: "Une erreur critique s'est produite. Rechargez la page pour réessayer. Si le problème persiste, contactez {email}.",
    reload: 'Recharger',
  },
  de: {
    backToHome: 'Zurück zur Startseite',
    goToDashboard: 'Zum Dashboard',
    backToHomepage: 'Zurück zur Startseite',
    goToHomepage: 'Zur Startseite',
    help: 'Hilfe & Support',

    notFoundLabel: 'Fehler 404',
    notFoundTitle: 'Seite nicht gefunden',
    notFoundBody: 'Die gesuchte Seite gibt es nicht, oder sie wurde verschoben. Prüfen Sie die URL oder nutzen Sie einen der Links unten.',

    errorLabel: 'Fehler 500',
    errorTitle: 'Etwas ist schiefgelaufen',
    errorBody: 'Ein unerwarteter Fehler ist aufgetreten. Er wurde vermerkt, und wir sehen ihn uns an. Sie können die Seite neu laden oder zum Dashboard zurückkehren. Wenn es weiter passiert, schreiben Sie an {email}.',
    tryAgain: 'Erneut versuchen',

    criticalTitle: 'Kritischer Fehler',
    criticalBody: 'Ein kritischer Fehler ist aufgetreten. Laden Sie die Seite neu, um es noch einmal zu versuchen. Wenn das Problem bleibt, wenden Sie sich bitte an {email}.',
    reload: 'Neu laden',
  },
  pt: {
    backToHome: 'Voltar ao início',
    goToDashboard: 'Ir para o painel',
    backToHomepage: 'Voltar à página inicial',
    goToHomepage: 'Ir para a página inicial',
    help: 'Ajuda e suporte',

    notFoundLabel: 'Erro 404',
    notFoundTitle: 'Página não encontrada',
    notFoundBody: 'A página que você procura não existe ou pode ter sido movida. Confira o URL ou use um dos links abaixo para continuar.',

    errorLabel: 'Erro 500',
    errorTitle: 'Algo deu errado',
    errorBody: 'Ocorreu um erro inesperado. Ele foi registrado e vamos analisar. Você pode recarregar a página ou voltar ao painel. Se continuar acontecendo, escreva para {email}.',
    tryAgain: 'Tentar de novo',

    criticalTitle: 'Erro crítico',
    criticalBody: 'Ocorreu um erro crítico. Recarregue a página para tentar de novo. Se o problema continuar, escreva para {email}.',
    reload: 'Recarregar',
  },
  ja: {
    backToHome: 'ホームに戻る',
    goToDashboard: 'ダッシュボードへ',
    backToHomepage: 'ホームページに戻る',
    goToHomepage: 'ホームページへ',
    help: 'ヘルプとサポート',

    notFoundLabel: 'エラー 404',
    notFoundTitle: 'ページが見つかりません',
    notFoundBody: 'お探しのページは存在しないか、移動した可能性があります。URLを確認するか、下のリンクからお戻りください。',

    errorLabel: 'エラー 500',
    errorTitle: '問題が発生しました',
    errorBody: '予期しないエラーが発生しました。エラーは記録されており、こちらで確認します。ページを再読み込みするか、ダッシュボードに戻ってください。繰り返し発生する場合は {email} までメールでご連絡ください。',
    tryAgain: 'もう一度試す',

    criticalTitle: '重大なエラー',
    criticalBody: '重大なエラーが発生しました。ページを再読み込みして、もう一度お試しください。問題が続く場合は {email} までご連絡ください。',
    reload: '再読み込み',
  },
  it: {
    backToHome: 'Torna alla home',
    goToDashboard: 'Vai alla dashboard',
    backToHomepage: 'Torna alla home page',
    goToHomepage: 'Vai alla home page',
    help: 'Aiuto e assistenza',

    notFoundLabel: 'Errore 404',
    notFoundTitle: 'Pagina non trovata',
    notFoundBody: "La pagina che cerchi non esiste o potrebbe essere stata spostata. Controlla l'URL oppure usa uno dei link qui sotto per proseguire.",

    errorLabel: 'Errore 500',
    errorTitle: 'Qualcosa è andato storto',
    errorBody: 'Si è verificato un errore imprevisto. È stato registrato e lo esamineremo. Puoi ricaricare la pagina o tornare alla dashboard. Se continua a succedere, scrivi a {email}.',
    tryAgain: 'Riprova',

    criticalTitle: 'Errore critico',
    criticalBody: 'Si è verificato un errore critico. Ricarica la pagina per riprovare. Se il problema persiste, contatta {email}.',
    reload: 'Ricarica',
  },
  ko: {
    backToHome: '홈으로 돌아가기',
    goToDashboard: '대시보드로 이동',
    backToHomepage: '홈페이지로 돌아가기',
    goToHomepage: '홈페이지로 이동',
    help: '도움말 및 지원',

    notFoundLabel: '오류 404',
    notFoundTitle: '페이지를 찾을 수 없습니다',
    notFoundBody: '찾으시는 페이지가 없거나 다른 곳으로 옮겨졌을 수 있습니다. URL을 확인하거나 아래 링크를 이용하세요.',

    errorLabel: '오류 500',
    errorTitle: '문제가 발생했습니다',
    errorBody: '예기치 않은 오류가 발생했습니다. 오류는 기록되었으며 저희가 확인하겠습니다. 페이지를 새로 고치거나 대시보드로 돌아가세요. 계속 발생하면 {email}으로 메일을 보내 주세요.',
    tryAgain: '다시 시도',

    criticalTitle: '심각한 오류',
    criticalBody: '심각한 오류가 발생했습니다. 페이지를 새로 고쳐 다시 시도하세요. 문제가 계속되면 {email}으로 문의해 주세요.',
    reload: '새로 고침',
  },
  zh: {
    backToHome: '返回首页',
    goToDashboard: '前往控制台',
    backToHomepage: '返回首页',
    goToHomepage: '前往首页',
    help: '帮助与客服',

    notFoundLabel: '错误 404',
    notFoundTitle: '页面不存在',
    notFoundBody: '你要找的页面不存在，或者已经移到别处。请检查网址，或通过下面的链接继续。',

    errorLabel: '错误 500',
    errorTitle: '出错了',
    errorBody: '出现意外错误。问题已记录，我们会查看。你可以重新加载页面，或返回控制台。如果问题一直出现，请写信至 {email}。',
    tryAgain: '重试',

    criticalTitle: '严重错误',
    criticalBody: '出现严重错误。请重新加载页面再试。如果问题仍然存在，请联系 {email}。',
    reload: '重新加载',
  },
};

export function errorPageCopy(locale) {
  return COPY[locale] ?? COPY.en;
}

export { COPY as ERROR_PAGE_COPY };
