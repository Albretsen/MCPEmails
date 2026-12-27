/** The coloured letters that stand in for a platform's logo. */
const MARKS = { mailchimp: 'M', brevo: 'B', mailerlite: 'ML', mailjet: 'MJ', practice: 'P' };

export default function Mark({ platform, small = false }) {
  return <span className={`nl-mark nl-mark-${platform}${small ? ' nl-mark-sm' : ''}`} aria-hidden="true">{MARKS[platform]}</span>;
}
