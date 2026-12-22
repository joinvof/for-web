# VOF Invites

"Invite a friend": members make personal one-use sign-up links for friends and
family. Our own code; the Stoat backend is not changed.

## The rules

| Rule                                                                    | Setting in `vof-invites.env`       |
| ----------------------------------------------------------------------- | ---------------------------------- |
| 3 friends per member, in total                                          | `INVITES_PER_MEMBER`               |
| A link lasts 48 hours. Unused, it goes back to the member               | `LINK_HOURS`                       |
| New members wait 24 hours after joining                                 | `WAIT_HOURS`                       |
| No wait for the Telegram OG role                                        | `NO_WAIT_ROLE_NAME`                |
| No limit and no wait for moderators and admins                          | `STAFF_ROLE_IDS`                   |
| At most 10 links made per member per day (stops make-and-cancel loops)  | `MAX_LINKS_PER_DAY`                |
| Admins can stop one person's invites                                    | `ADMIN_ROLE_IDS` + platform admins |
| Platform admins can switch everyone's invites off, moderators' included | in the app                         |
| Links stop working if the member leaves, is kicked or is banned         |                                    |

To change a setting, edit `vof-invites.env` on the droplet and run
`docker compose up -d vof-invites`. No new build is needed. The Help page
(`packages/client/public/legal/guides/faq.html`) mentions the numbers, so update it too.

## How it works

A link is `https://chat.joinvof.com/login/create/<code>`, where the code is a
Stoat sign-up code in `account_invites`. The friend signs up, and VOF Guard's
auto-join puts them in the MarkZ server.

Every 20 seconds the service looks for codes that were used, records who
invited whom, and deletes the used code. VOF Guard also refuses a used code
(`ENFORCE_ONE_USE_INVITES`), which covers those seconds.

A friend shows as joined once they have confirmed their email and picked a
username. If someone uses a link with an email that already has an account,
Stoat hands back the old account; the member just sees "waiting for your friend
to finish signing up", so links can't be used to test who is on VOF.

Records are in the `vof_invites` database: `links`, `members` (stopped people)
and `state` (the main switch). Run only one copy of this service.

## In the app

- **Invite a friend**: the person-with-a-plus button above Settings. Hidden
  while invites are off, except for platform admins, who find the main switch
  there.
- **Friend invites** (admins): right-click a member to see who invited them and
  whom they invited, and to stop their invites.

## Install on the droplet

```bash
curl -fsSLo /tmp/vof-invites-install.sh https://raw.githubusercontent.com/joinvof/for-web/vof/vof-services/invites/install.sh
bash /tmp/vof-invites-install.sh
```

It needs VOF Guard with auto-join set up. The first install starts with
invites **off**.

## Develop

```bash
npm ci
npm test
# also against a real MongoDB:
docker run -d --name m -p 127.0.0.1:27099:27017 mongo:7
MONGO_TEST_URL=mongodb://127.0.0.1:27099 npm test
```
