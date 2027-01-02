# Tag Quest account emails

Branded versions of every Supabase Auth email, in Tag Quest's navy and blue with the banner logo.
Made by `npm run emails` (tools/brand/emails.mjs); edit the words there, not in these files.

| File | Supabase template | Subject |
| --- | --- | --- |
| confirmation.html | Confirm sign up | Confirm your Tag Quest account |
| invite.html | Invite user | You're invited to Tag Quest |
| magic_link.html | Magic link | Your Tag Quest sign-in link |
| email_change.html | Change email address | Confirm your new Tag Quest email |
| recovery.html | Reset password | Reset your Tag Quest password |
| reauthentication.html | Reauthentication | Your Tag Quest code |

The logo strip loads from https://umbrit.github.io/tagquest/email/header.jpg, so it ships with every deploy.

## Switching them on

Supabase only lets free projects made after June 2026 change these emails once the project sends through
its own mail account (custom SMTP). So:

1. **Mail account.** No domain needed: make a Gmail for the game, turn on 2-step verification, then make an
   App password (Google Account → Security → App passwords). With a domain later, Resend or Brevo work too.
2. **Supabase → Authentication → Emails → SMTP settings**: turn on custom SMTP.
   Sender email = that Gmail, sender name = `Tag Quest`, host `smtp.gmail.com`, port `465`,
   username = that Gmail, password = the App password.
3. **Supabase → Authentication → Emails → Templates**: for each template above, paste the subject and
   the whole HTML file into the message body, then Save.
