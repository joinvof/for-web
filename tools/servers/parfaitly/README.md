# Parfaitly server on VOF

Draft layout for the Parfaitly community server on chat.joinvof.com (from the Parfaitly handoff, 12-19).

- `channels.txt`: 4 categories, 18 channels (16 text, 2 voice, 5 read-only)
- `roles.txt`: Team, Moderator, Beta Tester
- `pins/`: one welcome card per text channel, plus 10 how-to cards in Tips and Tutorials and a version history in Updates, posted by a "Parfaitly" bot
- `art/`: server icon (the circle-safe Parfaitly avatar) and banner

## Run on the droplet

Uses its own folder so the MarkZ server's `/root/tools/pins/.posted.json` is untouched.
Each script asks for your VOF password (and 2FA code) at a hidden prompt.

```sh
mkdir -p /root/parfaitly && cd /root/parfaitly
curl -sL https://codeload.github.com/joinvof/for-web/tar.gz/refs/heads/claude/project-thread-abjpxf \
  | tar xz --strip-components=1 --wildcards '*/tools/*'
cd tools
export VOF_EMAIL=<your VOF login email>

# 1. Create the server and its channels (prints the new server id)
VOF_SERVER_NAME="Parfaitly" python3 vof-channels.py servers/parfaitly/channels.txt
export VOF_SERVER_ID=<id printed above>

# 2. Roles
python3 vof-roles.py servers/parfaitly/roles.txt

# 3. Icon and banner
python3 vof-server-art.py --icon servers/parfaitly/art/parfaitly-icon-512.png \
  --banner servers/parfaitly/art/parfaitly-banner-1200x480.png

# 4. Pinned welcome cards, posted by a "Parfaitly" bot with the Team role
VOF_BOT_NAME=Parfaitly VOF_BOT_DISPLAY=Parfaitly VOF_BOT_ROLE=Team \
VOF_BOT_AVATAR=servers/parfaitly/art/parfaitly-icon-512.png \
  python3 vof-pins.py servers/parfaitly/pins/
```

Then in the app: delete the default "General" channel Stoat adds, give John the Team role,
and make an invite link (server settings > Invites).
