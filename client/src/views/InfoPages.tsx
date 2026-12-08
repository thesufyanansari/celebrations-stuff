import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import { AppLink, Breadcrumbs } from "../components/SharedUi";

export type StaticPageKey =
  | "about"
  | "contact"
  | "affiliate-disclosure"
  | "privacy-policy"
  | "terms-and-conditions"
  | "disclaimer";

const STATIC_PAGES: Record<
  Exclude<StaticPageKey, "contact">,
  {
    title: string;
    metaTitle: string;
    description: string;
    schemaType: "AboutPage" | "WebPage";
    intro: string;
    sections: { heading: string; body: string[] }[];
  }
> = {
  about: {
    title: "About Celebrations Stuff",
    metaTitle: "About Us",
    description:
      "Learn how Celebrations Stuff researches gift guides, kitchen upgrades, home essentials, and Amazon product recommendations.",
    schemaType: "AboutPage",
    intro:
      "Celebrations Stuff is an independent editorial product discovery and gift-guide publication helping readers choose practical, lasting items for everyday living and meaningful celebrations.",
    sections: [
      {
        heading: "Our Editorial Focus",
        body: [
          "We publish straightforward buying guides and curated shopping roundups across Home & Living, Gift Guides, Fashion, Beauty, Lifestyle, and Seasonal Finds.",
          "Rather than padding guides with filler, every article highlights clear buying criteria—materials, sizing, ease of maintenance, and who each option suits best—before linking directly to live Amazon listings.",
        ],
      },
      {
        heading: "How We Select Recommendations",
        body: [
          "Recommendations are selected based on practical utility, verified product specifications, feature-to-price value, and consistent customer feedback signals.",
          "Celebrations Stuff is reader-supported through the Amazon Services LLC Associates Program. When you follow a product link and make a qualifying purchase, we may earn a commission at no additional cost to you.",
        ],
      },
    ],
  },
  "affiliate-disclosure": {
    title: "Affiliate Disclosure",
    metaTitle: "Affiliate Disclosure",
    description:
      "Full disclosure of how Celebrations Stuff participates in the Amazon Services LLC Associates Program and displays advertisements.",
    schemaType: "WebPage",
    intro:
      "Transparency is central to our editorial work. This disclosure explains how Celebrations Stuff is funded and how affiliate links work across the site.",
    sections: [
      {
        heading: "Amazon Associates Program Participation",
        body: [
          "Celebrations Stuff is a participant in the Amazon Services LLC Associates Program, an affiliate advertising program designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.com.",
          "As an Amazon Associate, Celebrations Stuff earns from qualifying purchases. Product buttons labeled Buy Now include our affiliate tracking tag and take you to Amazon at the exact same price you would pay directly.",
        ],
      },
      {
        heading: "Editorial Independence & Pricing",
        body: [
          "Commission potential does not dictate editorial placement or buying advice. We link to current Amazon pages so readers can verify live prices, shipping options, and stock availability prior to checkout.",
          "Product prices and availability are accurate as of the date/time indicated on the Amazon listing and are subject to change without notice.",
        ],
      },
      {
        heading: "Display Advertising",
        body: [
          "Celebrations Stuff may also display advertising provided by Google AdSense or third-party ad networks. Advertisers do not influence our product roundups or editorial content.",
        ],
      },
    ],
  },
  "privacy-policy": {
    title: "Privacy Policy",
    metaTitle: "Privacy Policy",
    description:
      "How Celebrations Stuff handles anonymous usage metrics, contact form submissions, cookies, and third-party affiliate or ad links.",
    schemaType: "WebPage",
    intro:
      "This Privacy Policy describes what information Celebrations Stuff collects when you browse our articles or contact our editorial team.",
    sections: [
      {
        heading: "Information Collected",
        body: [
          "Browsing: Public readers do not need an account to read Celebrations Stuff. Standard server logs and basic aggregate page-view counts may be recorded to maintain site reliability and understand popular topics.",
          "Contact Form: When you submit a message via the Contact Us page, we store your name, email address, and message solely to read and respond to your inquiry.",
        ],
      },
      {
        heading: "Cookies, Advertising & Outbound Affiliate Links",
        body: [
          "Third-party advertising partners such as Google AdSense may use cookies to display relevant advertisements. You can manage personalized ad preferences through Google Ads Settings or your browser controls.",
          "Outbound product links redirect to Amazon.com. Once you navigate to Amazon, Amazon's own privacy notice and cookie practices apply.",
        ],
      },
      {
        heading: "Data Requests",
        body: [
          "You may request deletion of a prior contact message at any time by reaching out via our Contact page.",
        ],
      },
    ],
  },
  "terms-and-conditions": {
    title: "Terms & Conditions",
    metaTitle: "Terms & Conditions",
    description:
      "Terms governing the use of Celebrations Stuff editorial content, outbound Amazon links, and intellectual property.",
    schemaType: "WebPage",
    intro: "By accessing or reading Celebrations Stuff, you agree to the following terms and conditions.",
    sections: [
      {
        heading: "Informational Purpose",
        body: [
          "All articles, buying guides, and product comparisons on Celebrations Stuff are provided for general informational purposes. Product specifications, pricing, and availability on Amazon change frequently; the live Amazon listing controls at purchase.",
          "Content on this website does not constitute medical, legal, financial, or safety certification advice.",
        ],
      },
      {
        heading: "Affiliate Relationships",
        body: [
          "Outbound product links are affiliate links under the Amazon Associates Program. Qualifying purchases may earn a commission for Celebrations Stuff at no extra cost to you.",
        ],
      },
      {
        heading: "Intellectual Property",
        body: [
          "Original articles, site copy, and branding belong to Celebrations Stuff. Product trademarks, brand names, and third-party imagery remain the property of their respective owners.",
        ],
      },
    ],
  },
  disclaimer: {
    title: "Disclaimer",
    metaTitle: "Disclaimer",
    description: "Editorial, pricing, product safety, and affiliate disclaimers for Celebrations Stuff.",
    schemaType: "WebPage",
    intro:
      "Please review the following disclaimers regarding product pricing, availability, and informational content published on Celebrations Stuff.",
    sections: [
      {
        heading: "Pricing & Availability Accuracy",
        body: [
          "Any listed prices referenced in guides are illustrative snapshots only. Because Amazon prices, promotions, and inventory change continuously, always verify the current price, seller details, and return policy on Amazon before purchasing.",
        ],
      },
      {
        heading: "No Professional or Manufacturer Warranty",
        body: [
          "Celebrations Stuff does not manufacture, warehouse, ship, or warrant any products featured in our guides. Product warranties, customer support, and fulfillment are handled by Amazon or the respective brand/manufacturer.",
        ],
      },
      {
        heading: "Affiliate Compensation",
        body: [
          "Celebrations Stuff participates in the Amazon Services LLC Associates Program. See our Affiliate Disclosure for complete details.",
        ],
      },
    ],
  },
};

export function ContactView({ onNavigate }: { onNavigate: (href: string) => void }) {
  const [form, setForm] = useState({ name: "", email: "", message: "" });
  const send = useMutation({
    mutationFn: async () =>
      await api.submitContactMessage({
        name: form.name.trim(),
        email: form.email.trim(),
        message: form.message.trim(),
      }),
    onSuccess: () => setForm({ name: "", email: "", message: "" }),
  });

  const inputCls =
    "w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
  const labelCls = "mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-[var(--text-muted)]";

  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 pb-16 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Contact Us" }]} onNavigate={onNavigate} />

      <header className="mt-4 border-b border-[var(--border)] pb-8">
        <span className="kicker">Get in Touch</span>
        <h1 className="font-display mt-4 text-4xl leading-tight sm:text-5xl">Contact Us</h1>
        <p className="mt-3 leading-relaxed text-[var(--text-muted)]">
          Questions about a guide, a product recommendation, or a topic suggestion? Send us a message and our team will review it.
        </p>
      </header>

      {send.isSuccess ? (
        <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          <h2 className="font-display text-2xl">Message sent</h2>
          <p className="mt-2 text-[var(--text-muted)]">
            Thank you for reaching out. We have received your message and will reply using the email address provided.
          </p>
          <button
            type="button"
            onClick={() => send.reset()}
            className="mt-4 rounded-full border border-[var(--border-strong)] px-5 py-2.5 text-sm font-bold"
          >
            Send another message
          </button>
        </div>
      ) : (
        <form
          className="mt-8 flex flex-col gap-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (form.name.trim() && form.email.trim() && form.message.trim()) send.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="c-name">
                Your name *
              </label>
              <input
                id="c-name"
                className={inputCls}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Your name"
                required
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="c-email">
                Email address *
              </label>
              <input
                id="c-email"
                className={inputCls}
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="you@example.com"
                required
              />
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="c-message">
              Message *
            </label>
            <textarea
              id="c-message"
              className={inputCls}
              rows={6}
              value={form.message}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              placeholder="How can we help?"
              required
              maxLength={2000}
            />
          </div>
          {send.isError && (
            <p role="alert" className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-sm font-medium text-[var(--danger)]">
              {send.error instanceof ApiError ? send.error.message : "Could not send your message. Please try again."}
            </p>
          )}
          <button
            type="submit"
            disabled={!form.name.trim() || !form.email.trim() || !form.message.trim() || send.isPending}
            className="w-fit rounded-full bg-[var(--accent)] px-7 py-3 text-sm font-bold text-white transition hover:bg-[var(--accent-dark)] disabled:opacity-50"
          >
            {send.isPending ? "Sending…" : "Send message"}
          </button>
        </form>
      )}
    </main>
  );
}

export function StaticPageView({
  page,
  onNavigate,
}: {
  page: Exclude<StaticPageKey, "contact">;
  onNavigate: (href: string) => void;
}) {
  const copy = STATIC_PAGES[page];
  return (
    <main id="main-content" className="mx-auto max-w-3xl px-4 pb-16 pt-8">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: copy.metaTitle }]} onNavigate={onNavigate} />

      <article className="mt-4">
        <header className="border-b border-[var(--border)] pb-8">
          <span className="kicker">Celebrations Stuff</span>
          <h1 className="font-display mt-4 text-4xl leading-tight sm:text-5xl">{copy.title}</h1>
          <p className="mt-4 text-lg leading-relaxed text-[var(--text-muted)]">{copy.intro}</p>
        </header>
        <div className="mt-8 flex flex-col gap-8">
          {copy.sections.map((s) => (
            <section key={s.heading}>
              <h2 className="font-display border-b border-[var(--border)] pb-2 text-2xl">{s.heading}</h2>
              {s.body.map((p, i) => (
                <p key={i} className="mt-3 leading-relaxed text-[var(--text-muted)]">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}

export function NotFoundView({ onNavigate }: { onNavigate: (href: string) => void }) {
  return (
    <main id="main-content" className="mx-auto max-w-2xl px-4 py-20 text-center">
      <span className="kicker">Error 404</span>
      <h1 className="font-display mt-4 text-4xl sm:text-5xl">Page Not Found</h1>
      <p className="mt-4 leading-relaxed text-[var(--text-muted)]">
        The page you requested may have moved or does not exist. Explore our homepage or browse all published buying guides.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <AppLink
          href="/"
          onNavigate={onNavigate}
          className="rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-bold text-white hover:bg-[var(--accent-dark)]"
        >
          Return to Homepage
        </AppLink>
        <AppLink
          href="/blog/"
          onNavigate={onNavigate}
          className="rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-6 py-3 text-sm font-bold text-[var(--text)]"
        >
          Browse All Guides
        </AppLink>
      </div>
    </main>
  );
}
