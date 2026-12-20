// Everything the bot says on Telegram (HTML parse mode).

import { esc } from './telegram.mjs';

const ROLE_NAMES = { admin: 'Admin', mod: 'Moderator' };
const fmt = new Intl.NumberFormat('en-US');

const dateFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

export const T = {
  joinPost({ moved, total, wave }) {
    const waveLine = {
      closed: '⏳ Opening soon. Tap the button and you\'ll be first to hear when it opens.',
      staff: '⏳ Opening in waves: staff first, then everyone. Tap the button to save your spot.',
      early: '⏳ Opening in waves: early members now, everyone else soon. Tap the button to save your spot.',
      all: '🟢 Open to every member of this group.',
    }[wave] ?? '';
    return [
      '🦅 <b>VOF is moving to its own home</b>',
      '',
      'Voices of Freedom now has its own private chat at <b>chat.joinvof.com</b>: members only, with voice rooms, and no impostors.',
      '',
      'Every member of this group gets a <b>personal one-time invite</b>. Tap <b>Join VOF</b> below. The bot checks you\'re a member here and sends you your code.',
      '',
      'Everyone who moves over now gets the <b>Telegram OG</b> founding-member badge.',
      '',
      waveLine,
      '',
      total
        ? `✅ <b>${fmt.format(moved)}</b> of ${fmt.format(total)} members moved over`
        : `✅ <b>${fmt.format(moved)}</b> members moved over`,
    ].join('\n');
  },

  code({ code, codeExpiresAt, tgUsername }) {
    return [
      '✅ You\'re a member of the group, so this invite is yours.',
      '',
      `Your code: <code>${esc(code)}</code>`,
      `It works once, only for you, and runs out on ${dateFmt.format(new Date(codeExpiresAt))}. Please don't share it.`,
      '',
      '<b>1.</b> Tap <b>Create my VOF account</b> below. Your code is already filled in.',
      '<b>2.</b> Enter your email and a password, then open the email from VOF and tap its link.',
      `<b>3.</b> Log in and pick a username.${tgUsername ? ` Your Telegram name <b>${esc(tgUsername)}</b> is saved for you once your account is made, so nobody else can take it on VOF.` : ''}`,
      '',
      'I\'ll message you here as soon as your account is made.',
    ].join('\n');
  },

  claimed() {
    return [
      '🎉 <b>Your VOF account is made!</b>',
      '',
      'Last step: tap <b>Join the MarkZ room</b> below to step into the VOF server.',
      'If it asks you to log in first, log in, then tap the button again.',
    ].join('\n');
  },

  done({ staffRole, staffRoleGiven }) {
    const lines = [
      '🦅 <b>Welcome to VOF!</b>',
      '',
      'You\'re in, and your <b>Telegram OG</b> founding-member badge is on your profile.',
    ];
    if (staffRole && staffRoleGiven) lines.push(`You're staff here, so you've got the <b>${ROLE_NAMES[staffRole]}</b> role on VOF too.`);
    else if (staffRole) lines.push(`You're staff here, so a VOF admin will give you the <b>${ROLE_NAMES[staffRole]}</b> role shortly.`);
    lines.push('', 'Open VOF any time at chat.joinvof.com. On a phone, choose "Add to Home screen" in your browser menu to keep it like an app.');
    return lines.join('\n');
  },

  alreadyDone({ vofName }) {
    return `You've already moved over${vofName ? ` as <b>${esc(vofName)}</b>` : ''}. Open chat.joinvof.com to chat. If you can't get in, use "Forgot password" on the login page, or message a group admin.`;
  },

  notMember: 'I can only give invites to members of the MarkZ VOF Telegram group. Join the group, then tap <b>Join VOF</b> on the pinned post again.',
  banned: 'Sorry, this Telegram account can\'t get a VOF invite. If you think that\'s a mistake, message a group admin.',
  isBot: 'Bots can\'t join VOF.',
  notOpen: 'VOF is opening in waves so the server isn\'t swamped on day one. Your wave isn\'t open yet.\n\n✅ You\'re on the list. I\'ll message you here the moment it opens. 🦅',
  busy: 'Lots of people are moving over right now.\n\n✅ You\'re on the list. I\'ll message you here with your invite when there\'s room, usually within the hour.',
  slowDown: 'One moment, I\'m still working on your last request.',
  noGroup: 'The bot isn\'t set up yet. An admin needs to finish setup first.',
  checking: 'Your code was just used to make an account. I\'m checking it now and will message you in a moment.',
  trouble: 'Something went wrong on our side. Please try again in a few minutes.',

  mismatch: [
    'Your code was used with an email that <b>already had a VOF account</b>, so I couldn\'t link it to you.',
    '',
    'If that account is yours, a group admin can link it for you. I\'ve let the VOF team know. Otherwise tap <b>Join VOF</b> again for a new code and sign up with a different email.',
  ].join('\n'),

  expired: 'Your last code ran out before it was used, so here is a new one.',

  waitlistOpen: '🟢 <b>Your turn!</b> VOF is open for you now.',

  help: [
    'I give members of the MarkZ VOF Telegram group their personal invite to <b>chat.joinvof.com</b>.',
    '',
    'Tap /join to get yours.',
  ].join('\n'),

  adminHelp: [
    '<b>Admin commands</b>',
    '/status: how many have moved, the wave, the hourly limit',
    '/wave closed|staff|early|all: who can get a code',
    '/allow @user or id (several OK): let them in during the early wave',
    '/disallow @user or id',
    '/post: post the Join VOF message in the group and pin it. In a group with topics, send /vofpost inside the topic you want instead',
    '/find @user, Telegram id or VOF id: one member\'s record',
    '/reset @user or id: cancel their code so they can get a new one',
    '/link @user-or-id VOF-user-id: link someone who already had a VOF account',
  ].join('\n'),
};

export const BUTTONS = {
  join: botUsername => [[{ text: '🦅 Join VOF', url: `https://t.me/${botUsername}?start=join` }]],
  create: (webUrl, code) => [[{ text: 'Create my VOF account', url: `${webUrl}/login/create/${encodeURIComponent(code)}` }]],
  room: (webUrl, invite) => [[{ text: 'Join the MarkZ room', url: `${webUrl}/invite/${encodeURIComponent(invite)}` }]],
  open: webUrl => [[{ text: 'Open VOF', url: webUrl }]],
};
