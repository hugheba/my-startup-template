import type { Metadata } from 'next';

import { POLICY_VERSION } from '@/lib/privacy-policy';

/* Every statement here must describe what the code and the services really do.
 * A change to a tracker, a service or a form field changes this page and
 * POLICY_VERSION in the same pull request.
 *
 * Text in double square brackets is a placeholder. A production build stops
 * while one is left: see lib/privacy-guard.ts and "Privacy" in AGENTS.md. */

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'What personal data this website uses, why, and how to use your rights.',
};

export default function Page() {
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-7 [&_a]:underline [&_h2]:pt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
      <h1 className="text-3xl font-semibold">Privacy policy</h1>
      <p>
        Last updated <time dateTime={POLICY_VERSION}>{POLICY_VERSION}</time>.
      </p>
      <p role="note" className="border p-4 font-semibold">
        [[Draft for legal review. Delete this notice after a qualified person approves the text.]]
      </p>

      <h2>Who is responsible</h2>
      <p>
        [[Legal name of the company]], [[postal address]], runs this website and decides how the
        personal data described here is used. In European and UK law, that makes us the controller.
      </p>
      <p>
        Privacy contact: [[email address for privacy requests]]. [[Name the data protection officer
        and the EU or UK representative, if the law requires them. If not, delete this sentence.]]
      </p>

      <h2>What we use, and why</h2>
      <p>
        When you open a page, our hosting provider receives technical details of the request, such
        as your IP address, the time, the page and your browser type. We need them to deliver the
        page and to keep the website secure. Legal basis: [[legal basis for hosting and security
        logs, for example legitimate interest, and which interest]].
      </p>
      <p>This website has no accounts and no forms, and it uses no analytics.</p>
      <p>
        [[Confirm or change: we do not sell your personal data, share it for advertising, or use it
        for automated decisions that have legal or similarly significant effects on you.]]
      </p>

      <h2>Cookies and browser storage</h2>
      <p>This website stores nothing in your browser.</p>

      <h2>Who receives the data</h2>
      <ul>
        <li>[[Hosting provider: Vercel or Amazon Web Services]], which hosts the website.</li>
      </ul>

      <h2>Where the data goes</h2>
      <p>
        [[Countries where the company and each recipient process the data. For a transfer out of the
        European Economic Area or the UK, name the safeguard, for example an adequacy decision or
        standard contractual clauses, and say how to get a copy.]]
      </p>

      <h2>How long it is kept</h2>
      <ul>
        <li>Hosting logs: [[retention time, from the settings of the hosting provider]].</li>
      </ul>

      <h2>Your rights</h2>
      <p>
        You can ask us for a copy of your personal data, and ask us to correct it, delete it, limit
        how we use it, or give it to you in a format that you can move to another service. You can
        object to anything we do on the basis of our legitimate interests.
      </p>
      <p>
        Send your request to the privacy contact above. We answer within one month. We may ask you
        to confirm that the request is yours.
      </p>
      <p>
        You can also complain to a data protection authority: in the European Economic Area, to{' '}
        <a href="https://www.edpb.europa.eu/about-edpb/about-edpb/members_en">
          the authority of your country
        </a>
        ; in the UK, to{' '}
        <a href="https://ico.org.uk/make-a-complaint/">the Information Commissioner’s Office</a>.
      </p>

      <h2>Changes to this policy</h2>
      <p>When we change this policy, we publish it on this page with a new date.</p>
    </main>
  );
}
