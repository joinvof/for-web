# VOF Mailer

Puts VOF branding on the account emails that chat.joinvof.com sends.

The chat server's email wording is compiled into its program, so it can't be
changed in `Revolt.toml`. Instead of forking the server, it sends its emails to
this small service, which rewrites them and hands them to Postmark:

```
chat server  ->  vof-mailer:2525  ->  Postmark  ->  member
```

| Email | Subject |
| --- | --- |
| Sign-up and change of address | Confirm your email for VOF |
| Password reset | Reset your VOF password |
| Account deletion | Confirm deleting your VOF account |
| Suspension | Your VOF account has been suspended |

An email it doesn't recognise (say, after a server update) still goes out, in
the VOF layout, without any paragraph that names the upstream project.

To change the words or colours, edit `templates.mjs`.

## How it behaves

- It has no password of its own. It logs in to Postmark with the login the chat
  server gives it, which stays in `Revolt.toml`.
- It is only reachable from the other containers; no port is published.
- If Postmark refuses an email, the chat server gets an error, as it did before.
- The log has the kind of each email, never addresses or links.

## Install or update on the droplet

```bash
curl -fsSLo /tmp/vof-mailer-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/mailer/install.sh
bash /tmp/vof-mailer-install.sh you@example.com
```

It sends one sample of each email to that address and only then switches the
chat server over. It prints an undo command.

## Develop

```bash
npm install
npm test
```
