import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DATA_DELETION_ANCHOR, PRIVACY_PATH } from '@/lib/legal-pages'

/*
 * The privacy policy and terms of service of a Canvas server.
 *
 * They are DRAFTS: they describe what the software does, and they are not
 * legal advice. Whoever runs a server is the one bound by them, so have them
 * reviewed, and set the operator's name and contact e-mail address under
 * Settings, Server administration, Authentication.
 *
 * When behaviour described here changes (what is stored, which outside
 * services are contacted, how an account is deleted), change the text in the
 * same commit and move LEGAL_UPDATED.
 */

export const LEGAL_UPDATED = '2026-12-06'

export interface LegalContext {
  /** The person or company that runs this server; empty when the admin has not set it. */
  operatorName: string
  /** Where to reach them; empty when not set. */
  operatorEmail: string
  /** Host name of this server, as the visitor sees it. */
  host: string
}

function who({ operatorName }: LegalContext): string {
  return operatorName || 'the operator of this server'
}

function Contact({ operatorEmail }: LegalContext): ReactNode {
  if (!operatorEmail) return <>the administrator of this server</>
  return <a href={`mailto:${operatorEmail}`}>{operatorEmail}</a>
}

export function PrivacyContent(ctx: LegalContext) {
  return (
    <>
      <p>
        The Canvas server at {ctx.host} is run by {who(ctx)}, referred to as "we" below. Canvas keeps your notes,
        files, links, tasks, e-mail and other personal information in workspaces that belong to you. This policy
        says what the server stores about you, why, and what you can do about it. For any question about your data,
        write to <Contact {...ctx} />.
      </p>

      <h2>What we store</h2>
      <ul>
        <li>Your account: user name, e-mail address, account type and status, the way you sign in, and when the account was created and last changed.</li>
        <li>If you sign in with a password: the password, kept only as a salted hash (bcrypt). We cannot read it.</li>
        <li>
          If you sign in with Google or Facebook: your account identifier with that provider, your name, your e-mail
          address and the address of your profile picture. We ask the provider for nothing else, and we never see
          your password there.
        </li>
        <li>
          If you sign in through a company directory or a mail server (LDAP or IMAP), where this server offers it:
          your password is passed to that directory or mail server to be checked and is not stored here. Group
          memberships reported by a directory are stored with your account.
        </li>
        <li>
          Your content: everything you put into your workspaces, such as notes, files, links, tasks and contacts,
          and the e-mail, messages and calendar events of the accounts you connect. This includes the settings of
          those connections and the access tokens you give Canvas for them.
        </li>
        <li>
          Access tokens and devices: the API tokens you create (stored as hashes), and for each app or device you
          register its name, type, operating system, host name and the time it was last seen.
        </li>
        <li>History: a record per workspace of what was added, changed, filed or deleted and by which account, and your conversations with the agents you run.</li>
        <li>Technical data: your IP address and the requests your browser or apps make, in the server logs, and a count of recent sign-in attempts per IP address.</li>
      </ul>

      <h2>Why, and on what legal basis</h2>
      <p>
        We use this data to provide the service you signed up for (performance of a contract, Art. 6(1)(b) GDPR)
        and to keep it secure and running, which includes limiting sign-in attempts and investigating faults
        (legitimate interest, Art. 6(1)(f) GDPR).
      </p>
      <p>
        We do not sell your data, show advertising, build advertising profiles or use third-party analytics. Your
        content is processed only to provide the features you use, such as search, previews and the automation
        rules you set up.
      </p>

      <h2>Where your data is and who receives it</h2>
      <p>
        Your data is stored on the server we operate and on the storage locations added to a workspace, for example
        an S3 bucket, a Google Drive or a network drive. Other parties receive data only when a feature that needs
        them is used:
      </p>
      <ul>
        <li>Google or Facebook, when you sign in with them. They learn that you sign in to this server and handle that under their own privacy policies.</li>
        <li>The services you connect yourself, such as a mail server, GitHub, Slack, Microsoft Teams, Google Calendar or Google Drive. Canvas contacts them with the access you gave it.</li>
        <li>
          AI features (search by meaning, image descriptions, agents) send the content they work on to the AI
          service set up for them. That is either a service on this server or an outside provider chosen by you
          or by us. The settings of a workspace or an agent show which one is used.
        </li>
        <li>Our e-mail provider, when the server sends you a verification or password-reset message.</li>
        <li>The people you share with. Members you invite to a workspace and anyone who holds a public link you created can see what you shared.</li>
        <li>
          Sites your browser contacts directly when you use certain features: OpenStreetMap for maps and place
          search, YouTube (in its privacy-enhanced mode) when you open a saved video link, and Iconify when you
          search for an icon. These sites see your IP address.
        </li>
      </ul>
      <p>
        The administrators of this server can technically access stored data. They do so only where operating the
        service, securing it or the law requires it.
      </p>

      <h2>Cookies and browser storage</h2>
      <p>
        There are no advertising or tracking cookies. Your browser's local storage keeps your sign-in token and
        your appearance and layout settings, and a copy of your content if you turn on offline use. A short-lived
        cookie is set when you open or download a file, so that your browser is allowed to load it. All of this is
        strictly necessary for the service to work.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your account and content for as long as you have the account. You can delete documents and whole
        workspaces at any time. Deleted items can remain in a workspace's trash and in our backups for a limited
        time before they are gone for good. Server logs are kept only as long as needed to operate and secure the
        service.
      </p>

      <h2 id={DATA_DELETION_ANCHOR}>Deleting your data</h2>
      <ol>
        <li>To delete part of your content, delete the documents or the workspace in Canvas.</li>
        <li>
          To delete your account and everything stored for it, write to <Contact {...ctx} /> from the e-mail address
          of the account. We delete the account and its content within one month and confirm it to you.
        </li>
        <li>
          If you signed in with Google or Facebook, you can also remove this app in your Google Account (Security,
          third-party connections) or in Facebook (Settings, Apps and Websites). That stops the sign-in. It does
          not delete the data stored here, so send us a request as described above.
        </li>
      </ol>

      <h2>Your rights</h2>
      <p>
        You have the right to access your data, to have it corrected or deleted, to restrict or object to its
        processing, and to receive it in a portable form. You can download your documents and files from Canvas
        yourself at any time. You also have the right to complain to the data protection authority of your country.
      </p>

      <h2>Changes</h2>
      <p>
        When this policy changes, the new version is published on this page with its date. If a change affects how
        we use data you already gave us, we tell you by e-mail or in the app before it takes effect.
      </p>
    </>
  )
}

export function TermsContent(ctx: LegalContext & { sourceUrl: string | null }) {
  return (
    <>
      <p>
        These terms apply to your use of the Canvas server at {ctx.host}, run by {who(ctx)}, referred to as "we"
        below. By creating an account or signing in, you agree to them.
      </p>

      <h2>The service</h2>
      <p>
        Canvas is a place to keep and organise your own information: notes, files, links, tasks, e-mail and more,
        in workspaces that belong to you. We may add, change or remove features.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 16 years old.</li>
        <li>Give an e-mail address you can be reached at, and keep your password and access tokens to yourself.</li>
        <li>You are responsible for what happens under your account. That includes the apps, devices and agents you connect with a token.</li>
        <li>Tell us without delay if you think someone else has access to your account.</li>
      </ul>

      <h2>Your content</h2>
      <p>
        What you store in Canvas stays yours. You give us only the permission we need to store it, back it up and
        process it for the features you use. You are responsible for having the right to store it, including
        content brought in from accounts you connect, and for whom you share it with.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not store or share content that is unlawful or that infringes the rights of others.</li>
        <li>Do not upload malware, and do not try to get into other accounts or parts of the server you were not given access to.</li>
        <li>Do not overload the server, and do not use it to send spam.</li>
        <li>Do not resell access to this server without our written agreement.</li>
      </ul>

      <h2>Other services</h2>
      <p>
        You can connect Canvas to services run by others, such as Google, Facebook, GitHub, Slack or your mail
        provider. Your use of those services is governed by their terms. We are not responsible for them or for
        the websites that saved links point to.
      </p>

      <h2>AI features</h2>
      <p>
        Summaries, descriptions, search results and agent answers are produced by AI models and can be wrong.
        Check them before you rely on them. An agent acts with the access you give it, and you are responsible for
        what it does with that access.
      </p>

      <h2>Availability and backups</h2>
      <p>
        We provide the service as it is, without a guarantee that it is always available or free of errors. Keep
        your own copy of anything you cannot afford to lose.
      </p>

      <h2>Liability</h2>
      <p>
        As far as the law allows, we are not liable for indirect damage, lost profit or lost data that results from
        using the service. Nothing in these terms limits liability that cannot be limited by law, or the rights you
        have as a consumer.
      </p>

      <h2>Ending</h2>
      <p>
        You can stop using the service at any time and ask us to delete your account, as described in the{' '}
        <Link to={PRIVACY_PATH}>privacy policy</Link>. We may suspend or close an account that breaks these terms or
        puts the service or other users at risk. If we shut the service down, we give you reasonable notice so that
        you can take your data with you.
      </p>

      <h2>The software</h2>
      <p>
        Canvas is free software, licensed under the GNU Affero General Public License, version 3 or later.{' '}
        {ctx.sourceUrl
          ? <>The source code of the version running here is at <a href={ctx.sourceUrl} target="_blank" rel="noreferrer">{ctx.sourceUrl}</a>. </>
          : null}
        The licence covers the software. These terms cover your use of this server.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        We may update these terms. The current version is on this page with its date, and we announce a change that
        matters to you by e-mail or in the app before it takes effect. If you keep using the service after that,
        you accept the new terms.
      </p>

      <h2>Governing law</h2>
      <p>
        These terms are governed by the law of the country in which we are established. If you are a consumer, the
        mandatory protections of the country you live in continue to apply.
      </p>

      <h2>Contact</h2>
      <p>
        <Contact {...ctx} />
      </p>
    </>
  )
}
