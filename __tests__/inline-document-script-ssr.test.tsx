/** @jest-environment node */
import { renderToStaticMarkup } from 'react-dom/server';
import InlineDocumentScript from '../src/components/InlineDocumentScript';

it('keeps document scripts executable in server HTML before the following content', () => {
  const markup = renderToStaticMarkup(<>
    <InlineDocumentScript id="bootstrap" html="window.documentBootstrap=true;" data-grid-next-page="/api/page?cursor=a&amp;b" />
    <main id="feed">Feed</main>
  </>);
  expect(markup).toContain('type="text/javascript"');
  expect(markup).toContain('window.documentBootstrap=true;');
  expect(markup.indexOf('</script>')).toBeLessThan(markup.indexOf('<main'));
  expect(markup).toContain('id="bootstrap"');
});
