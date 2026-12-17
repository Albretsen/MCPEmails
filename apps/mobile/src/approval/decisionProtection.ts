// A choice coming from an OS notification always goes through the protected
// review path. Only a fresh in-app action can use the one-tap preference.
export function decisionProtection(live: {
  fromNotification: boolean;
  verifyDecisions: boolean;
  edited: boolean;
  noDelivery: boolean;
}, scheduled: boolean) {
  return {
    verify: live.verifyDecisions || live.fromNotification,
    confirm: scheduled || live.edited || live.fromNotification || live.noDelivery,
  };
}
