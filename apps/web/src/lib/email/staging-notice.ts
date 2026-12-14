// No identifiers, bearer links or message fields leave the app in a notice.
export function stagingNotice(approval = false) {
  const url = 'https://staging.mcpemails.com/dashboard' + (approval ? '/approvals' : '');
  const subject = 'MCPEmails staging update';
  return {
    subject,
    text: 'Sign in to review your update. ' + url,
    html: `<a href="${url}">Sign in to review your update</a>`,
    unsubscribe: '',
  };
}
