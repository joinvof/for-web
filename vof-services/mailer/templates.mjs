// The words and look of every account email VOF sends.
// Email apps ignore most modern CSS, so the layout is tables with inline styles.

const NAVY = "#0E214D";
const GOLD = "#C9A227";

/**
 * Wording for each kind of email. `button` is only used when there is a link.
 */
export const EMAILS = {
  verify: {
    subject: "Confirm your email for VOF",
    heading: "Confirm your email",
    lines: [
      "Welcome to VOF, Voices of Freedom. Tap the button below to confirm that this email address is yours.",
    ],
    button: "Confirm my email",
    note: "If you didn't sign up for VOF or change your email there, you can ignore this message.",
  },
  reset: {
    subject: "Reset your VOF password",
    heading: "Reset your password",
    lines: [
      "Someone asked to reset the password for your VOF account, or tried to sign up again with this email address. If that was you, tap the button below to choose a new password.",
    ],
    button: "Choose a new password",
    note: "If you didn't ask for this, you can ignore this message. Your password stays the same.",
  },
  deletion: {
    subject: "Confirm deleting your VOF account",
    heading: "Delete your account?",
    lines: [
      "Someone asked to delete your VOF account. If that was you, tap the button below to confirm.",
    ],
    button: "Delete my account",
    note: "If you didn't ask for this, don't tap the button. Someone may be signed in to your account, so change your password right away.",
  },
  suspension: {
    subject: "Your VOF account has been suspended",
    heading: "Your account has been suspended",
    lines: ["Your VOF account has been suspended for breaking the rules."],
    note: "If you think this is a mistake, write to admin@joinvof.com.",
  },
};

const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

/**
 * Build one email.
 * @param mail Entry of EMAILS, or the same shape for an unrecognised email
 * @param details { to, url, reason, appUrl }
 * @returns { subject, text, html }
 */
export function render(mail, { to, url, reason, appUrl }) {
  const host = new URL(appUrl).host;
  const lines = reason ? [...mail.lines, `Reason: ${reason}`] : mail.lines;
  const safety = "VOF staff will never ask for your password.";
  const footer = [
    `Sent to ${to} by VOF, Voices of Freedom.`,
    `${host} · Questions? Write to admin@joinvof.com`,
  ];

  const text = [
    mail.heading,
    ...lines,
    ...(url ? [`${mail.button}: ${url}`] : []),
    ...(mail.note ? [mail.note] : []),
    safety,
    "--\n" + footer.join("\n"),
  ].join("\n\n");

  const p = (body, style = "") =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:#26324d;${style}">${body}</p>`;
  const small = "font-size:14px;line-height:21px;color:#5a6478;";
  const link = escapeHtml(url ?? "");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(mail.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#eef1f7;font-family:Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef1f7">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td align="center" bgcolor="${NAVY}" style="padding:24px;border-radius:12px 12px 0 0;border-bottom:4px solid ${GOLD};">
<img src="${escapeHtml(appUrl)}/assets/web/android-chrome-192x192.png" width="72" height="72" alt="VOF" style="display:block;border:0;color:#ffffff;font-size:24px;font-weight:bold;">
<div style="padding-top:12px;font-size:14px;letter-spacing:1px;color:#ffffff;">Voices of Freedom</div>
</td></tr>
<tr><td bgcolor="#ffffff" style="padding:32px 28px 16px;">
<h1 style="margin:0 0 16px;font-size:24px;line-height:30px;color:${NAVY};">${escapeHtml(mail.heading)}</h1>
${lines.map((line) => p(escapeHtml(line).replace(/\n/g, "<br>"))).join("\n")}
${
  url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td bgcolor="${NAVY}" style="border-radius:8px;"><a href="${link}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">${escapeHtml(mail.button)}</a></td></tr></table>
${p(`Button not working? Copy this link into your browser:<br><a href="${link}" style="color:${NAVY};word-break:break-all;">${link}</a>`, small)}`
    : ""
}
${mail.note ? p(escapeHtml(mail.note), small) : ""}
${p(escapeHtml(safety), small)}
</td></tr>
<tr><td align="center" bgcolor="#ffffff" style="padding:16px 28px 24px;border-top:1px solid #e3e7ef;border-radius:0 0 12px 12px;font-size:12px;line-height:18px;color:#5a6478;">
${footer.map(escapeHtml).join("<br>")}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject: mail.subject, text, html };
}
