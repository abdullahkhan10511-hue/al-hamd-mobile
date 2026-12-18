export interface RedirectRule {
  source: string;
  destination: string;
  permanent: boolean;
}

export const STOREFRONT_PERMANENT_REDIRECTS: RedirectRule[] = [
  {
    source: '/track-order',
    destination: '/contact',
    permanent: true,
  },
  {
    source: '/faq',
    destination: '/contact',
    permanent: true,
  },
  {
    source: '/about',
    destination: '/contact',
    permanent: true,
  },
  {
    source: '/shipping-policy',
    destination: '/shipping-returns',
    permanent: true,
  },
  {
    source: '/refund-policy',
    destination: '/shipping-returns',
    permanent: true,
  },
  {
    source: '/return-policy',
    destination: '/shipping-returns',
    permanent: true,
  },
];

