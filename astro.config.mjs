import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: process.env.SITE_URL || 'https://alwnraj.github.io',
  base: process.env.BASE_PATH || '/',
  trailingSlash: 'always',
  build: {
    inlineStylesheets: 'always',
  },
  integrations: [mdx(), sitemap()],
  markdown: {
    shikiConfig: {
      theme: 'monokai',
      transformers: [
        {
          span(node) {
            const style = String(node.properties?.style || '');
            if (/color:\s*#f92672/i.test(style)) {
              node.properties.style = style.replace(/#f92672/i, '#ff6699');
            } else if (/color:\s*#75715e/i.test(style)) {
              node.properties.style = style.replace(/#75715e/i, '#b0ac98');
            }
          },
        },
      ],
    },
  },
});
