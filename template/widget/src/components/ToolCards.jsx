import React from "react";

const ExternalLinkIcon = ({ size = 11 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0, marginLeft: 2 }}
  >
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </svg>
);

const PhoneIcon = ({ size = 12 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
);

const MailIcon = ({ size = 12 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
  >
    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
    <polyline points="22,6 12,13 2,6" />
  </svg>
);

const PLATFORM_LABELS = {
  android: "Android",
  ios: "iOS",
  web: "Web Portal",
  other: "Link",
};

const SOCIAL_META = {
  facebook: { label: "Facebook", cls: "bm-social-fb" },
  instagram: { label: "Instagram", cls: "bm-social-ig" },
  linkedin: { label: "LinkedIn", cls: "bm-social-in" },
  youtube: { label: "YouTube", cls: "bm-social-yt" },
  x: { label: "X (Twitter)", cls: "bm-social-x" },
  twitter: { label: "X (Twitter)", cls: "bm-social-x" },
  website: { label: "Website", cls: "bm-social-website" },
};

const GlobeIcon = ({ size = 13 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ flexShrink: 0 }}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="10" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);

const SmartphoneIcon = ({ size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
    <line x1="12" y1="18" x2="12.01" y2="18" />
  </svg>
);

/**
 * AppDownloadCard
 * Renders official app and portal links dynamically from config/tool payload.
 */
export const AppDownloadCard = ({ items = [], companyName = "" }) => {
  const validItems = Array.isArray(items)
    ? items.filter((item) => item && item.label && item.url)
    : [];

  if (validItems.length === 0) return null;

  return (
    <div className="bm-app-card">
      <div className="bm-app-header-row">
        <div className="bm-app-title-group">
          <div className="bm-app-icon-squircle">
            <SmartphoneIcon size={18} />
          </div>
          <div>
            <div className="bm-app-name-text">
              {companyName ? `${companyName} Apps & Portals` : "Official Apps & Portals"}
            </div>
            <div className="bm-app-rating-text">Verified Official Links</div>
          </div>
        </div>
        <span className="bm-app-verified-tag">Official</span>
      </div>

      <div className="bm-app-actions">
        {validItems.map((item, idx) => (
          <a
            key={`${item.label}-${idx}`}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className={idx === 0 ? "bm-playstore-btn" : "bm-webportal-btn"}
          >
            <span>{item.label}</span>
            <span className="bm-app-action-meta">
              {item.platform && PLATFORM_LABELS[item.platform] && (
                <span className="bm-app-platform-pill">{PLATFORM_LABELS[item.platform]}</span>
              )}
              <ExternalLinkIcon size={11} />
            </span>
          </a>
        ))}
      </div>
    </div>
  );
};

/**
 * SupportContactCard
 * Renders only non-empty support contact fields from config/tool payload.
 */
export const SupportContactCard = ({ contact = {}, companyName = "" }) => {
  const phone = (contact?.phone || "").trim();
  const email = (contact?.email || "").trim();
  const hours = (contact?.hours || "").trim();
  const address = (contact?.address || "").trim();

  if (!phone && !email && !hours && !address) return null;

  return (
    <div className="bm-support-card">
      <div className="bm-support-card-head">
        <span>🏢</span>
        <span>{companyName ? `${companyName} • Official Support` : "Official Support"}</span>
      </div>

      {(phone || email) && (
        <div className="bm-support-contact-list">
          {phone && (
            <div className="bm-support-contact-item">
              <span>Phone:</span>
              <a
                href={`tel:${phone.replace(/\s+/g, "")}`}
                className="bm-support-action-link"
              >
                <PhoneIcon size={12} />
                <span>{phone}</span>
              </a>
            </div>
          )}

          {email && (
            <div className="bm-support-contact-item">
              <span>Email:</span>
              <a href={`mailto:${email}`} className="bm-support-action-link">
                <MailIcon size={12} />
                <span>{email}</span>
              </a>
            </div>
          )}
        </div>
      )}

      {hours && (
        <div className="bm-support-address-row">
          <span>⏰</span>
          <span>{hours}</span>
        </div>
      )}

      {address && (
        <div className="bm-support-address-row">
          <span>📍</span>
          <span>{address}</span>
        </div>
      )}
    </div>
  );
};

/**
 * SocialMediaCard
 * Renders only non-empty social media links from config/tool payload.
 */
export const SocialMediaCard = ({ links = {}, companyName = "" }) => {
  const activeEntries = Object.entries(links || {}).filter(
    ([, url]) => typeof url === "string" && url.trim().length > 0
  );

  if (activeEntries.length === 0) return null;

  return (
    <div className="bm-social-card">
      <div className="bm-social-card-head">
        <span>🌐</span>
        <span>{companyName ? `${companyName} Social Channels` : "Official Social Channels"}</span>
      </div>

      <div className="bm-social-links-grid">
        {activeEntries.map(([platform, url]) => {
          const meta = SOCIAL_META[String(platform).toLowerCase()] || {
            label: platform.charAt(0).toUpperCase() + platform.slice(1),
            cls: "bm-social-generic",
          };
          return (
            <a
              key={platform}
              href={url.trim()}
              target="_blank"
              rel="noopener noreferrer"
              className={`bm-social-pill ${meta.cls}`}
            >
              <GlobeIcon size={13} />
              <span>{meta.label}</span>
              <ExternalLinkIcon size={11} />
            </a>
          );
        })}
      </div>
    </div>
  );
};
