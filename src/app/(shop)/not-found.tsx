import Link from 'next/link';
import { ErrorScreen } from '@/components/content/ErrorScreen';

// 404 inside the shop (unknown product or category): the shop layout supplies the nav and footer.
export default function ShopNotFound() {
  return (
    <ErrorScreen
      code="404"
      title="We couldn’t find that page"
      actions={
        <>
          <Link className="btn btn--solid" href="/shop">
            Browse all products
          </Link>
          <Link className="btn" href="/search">
            Search
          </Link>
        </>
      }
    >
      This product or category may have moved, sold out for good, or never existed. Try the shop or a search.
    </ErrorScreen>
  );
}
