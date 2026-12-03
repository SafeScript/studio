#!/usr/bin/env node
/**
 * safestudio-to-pptx.js — Convert a .safestudio project file to .pptx
 *
 * Usage:
 *   node safestudio-to-pptx.js input.safestudio [output.pptx]
 *
 * Reads a .safestudio JSON file and generates a PowerPoint presentation.
 * Each section maps to a slide; theme colors carry over.
 */

const pptxgen = require('pptxgenjs');
const fs = require('fs');
const path = require('path');

const PALETTES = {
  indigo:  { dk1:'1A1C2E', lt1:'FFFFFF', dk2:'6B7280', lt2:'F3F4F6', accent1:'6366F1', accent2:'8B5CF6', accent3:'A78BFA', accent4:'818CF8', accent5:'C4B5FD', accent6:'4F46E5', hlink:'6366F1', folHlink:'8B5CF6' },
  blue:    { dk1:'1E293B', lt1:'FFFFFF', dk2:'64748B', lt2:'F1F5F9', accent1:'3B82F6', accent2:'60A5FA', accent3:'93C5FD', accent4:'2563EB', accent5:'BFDBFE', accent6:'1D4ED8', hlink:'3B82F6', folHlink:'60A5FA' },
  emerald: { dk1:'1A2E2A', lt1:'FFFFFF', dk2:'6B7280', lt2:'F0FDF4', accent1:'10B981', accent2:'34D399', accent3:'6EE7B7', accent4:'059669', accent5:'A7F3D0', accent6:'047857', hlink:'10B981', folHlink:'34D399' },
  rose:    { dk1:'2E1A1E', lt1:'FFFFFF', dk2:'6B7280', lt2:'FFF1F2', accent1:'F43F5E', accent2:'FB7185', accent3:'FDA4AF', accent4:'E11D48', accent5:'FECDD3', accent6:'BE123C', hlink:'F43F5E', folHlink:'FB7185' },
  amber:   { dk1:'2E2A1A', lt1:'FFFFFF', dk2:'6B7280', lt2:'FFFBEB', accent1:'F59E0B', accent2:'FBBF24', accent3:'FCD34D', accent4:'D97706', accent5:'FDE68A', accent6:'B45309', hlink:'F59E0B', folHlink:'FBBF24' },
  cyan:    { dk1:'1A2E2E', lt1:'FFFFFF', dk2:'6B7280', lt2:'ECFEFF', accent1:'06B6D4', accent2:'22D3EE', accent3:'67E8F9', accent4:'0891B2', accent5:'A5F3FC', accent6:'0E7490', hlink:'06B6D4', folHlink:'22D3EE' },
};

function strip(html) {
  return (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|li|h[1-6]|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function heading(html) {
  const m = (html || '').match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i);
  return m ? strip(m[1]) : strip(html).split('\n')[0];
}

function body(html) {
  const text = strip(html);
  const lines = text.split('\n');
  return lines.length > 1 ? lines.slice(1).join('\n').trim() : '';
}

async function convert(inputPath, outputPath) {
  const raw = fs.readFileSync(inputPath, 'utf-8');
  const data = JSON.parse(raw);

  let pages;
  if (data.type === 'project' && data.pages) {
    pages = data.pages;
  } else if (data.type === 'page' && data.page) {
    pages = [data.page];
  } else if (data.page) {
    pages = [data.page];
  } else {
    console.error('Not a valid .safestudio file');
    process.exit(1);
  }

  const theme = pages[0].theme || { palette: 'indigo', bg: 'dark' };
  const pal = PALETTES[theme.palette] || PALETTES.indigo;
  const isDark = theme.bg === 'dark';

  const THEME = {
    name: data.name || 'Safe Studio',
    headFontFace: 'Calibri',
    bodyFontFace: 'Calibri',
    colors: {
      dk1: pal.dk1, lt1: pal.lt1, dk2: pal.dk2, lt2: pal.lt2,
      accent1: pal.accent1, accent2: pal.accent2, accent3: pal.accent3,
      accent4: pal.accent4, accent5: pal.accent5, accent6: pal.accent6,
      hlink: pal.hlink, folHlink: pal.folHlink
    }
  };

  const pres = new pptxgen();
  pres.layout = 'LAYOUT_WIDE';
  pres.author = 'Safe Studio';
  pres.title = data.name || pages[0].title || 'Presentation';
  pres.subject = pres.title;
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };

  pres.defineSlideMaster({
    title: 'TITLE_SLIDE',
    background: { color: isDark ? pal.dk1 : pal.lt1 },
    objects: [
      { placeholder: { options: { name: 'title', type: 'title', x: 0.8, y: 1.5, w: 11.7, h: 2.0, fontSize: 44, bold: true, color: isDark ? pal.lt1 : pal.dk1, align: 'center', isTextBox: true } } },
      { placeholder: { options: { name: 'body', type: 'body', x: 1.5, y: 3.8, w: 10.3, h: 1.5, fontSize: 20, color: isDark ? pal.lt2 : pal.dk2, align: 'center', isTextBox: true } } }
    ]
  });

  pres.defineSlideMaster({
    title: 'CONTENT_SLIDE',
    background: { color: isDark ? pal.dk1 : pal.lt1 },
    objects: [
      { placeholder: { options: { name: 'title', type: 'title', x: 0.8, y: 0.4, w: 11.7, h: 0.8, fontSize: 28, bold: true, color: isDark ? pal.lt1 : pal.dk1, isTextBox: true } } }
    ]
  });

  pres.defineSlideMaster({
    title: 'CTA_SLIDE',
    background: { color: pal.accent1 },
    objects: [
      { placeholder: { options: { name: 'title', type: 'title', x: 0.8, y: 1.8, w: 11.7, h: 2.0, fontSize: 40, bold: true, color: 'FFFFFF', align: 'center', isTextBox: true } } },
      { placeholder: { options: { name: 'body', type: 'body', x: 2.0, y: 4.0, w: 9.3, h: 1.0, fontSize: 18, color: 'FFFFFF', align: 'center', isTextBox: true } } }
    ]
  });

  let slideCount = 0;

  pages.forEach(page => {
    pres.addSection({ title: page.title || 'Page' });
    (page.sections || []).forEach(sec => {
      const layout = sec.layoutKey || 'text-full';
      const cat = layout.split('-')[0];
      const blocks = sec.blocks || [];

      if (layout === 'nav-bar' || layout.startsWith('footer') || layout.startsWith('logo-bar')) return;

      slideCount++;

      if (cat === 'hero' || (cat === 'cta' && layout !== 'cta-banner')) {
        const slide = pres.addSlide({ masterName: layout.startsWith('cta') ? 'CTA_SLIDE' : 'TITLE_SLIDE', sectionTitle: page.title });
        const titleBlock = blocks.find(b => b.role === 'heading');
        const textBlock = blocks.find(b => b.role === 'text');
        const actionBlock = blocks.find(b => b.role === 'action');
        slide.addText(heading(titleBlock ? titleBlock.content : ''), { placeholder: 'title' });
        let subtitle = '';
        if (textBlock) subtitle = strip(textBlock.content);
        if (actionBlock) subtitle += (subtitle ? '\n' : '') + strip(actionBlock.content);
        if (subtitle) slide.addText(subtitle, { placeholder: 'body' });

      } else if (cat === 'features' || cat === 'cards') {
        const slide = pres.addSlide({ masterName: 'CONTENT_SLIDE', sectionTitle: page.title });
        slide.addText(sec.customId || layout.replace(/-/g, ' '), { placeholder: 'title' });
        const cols = blocks.length || 3;
        const colW = (11.7 / cols) - 0.3;
        blocks.forEach((b, i) => {
          const x = 0.8 + i * (colW + 0.3);
          const h = heading(b.content);
          const bd = body(b.content);
          slide.addShape(pres.ShapeType.roundRect, { x, y: 1.5, w: colW, h: 4.5, fill: { color: isDark ? '2A2D3E' : 'F5F6FA' }, rectRadius: 0.15 });
          if (h) slide.addText(h, { x: x + 0.2, y: 1.7, w: colW - 0.4, h: 0.6, fontSize: 16, bold: true, color: isDark ? pal.lt1 : pal.dk1, isTextBox: true, margin: 0 });
          if (bd) slide.addText(bd, { x: x + 0.2, y: 2.4, w: colW - 0.4, h: 3.3, fontSize: 12, color: isDark ? pal.lt2 : pal.dk2, isTextBox: true, margin: 0, valign: 'top' });
        });

      } else if (cat === 'stats') {
        const slide = pres.addSlide({ masterName: 'CONTENT_SLIDE', sectionTitle: page.title });
        slide.addText(sec.customId || 'Key Metrics', { placeholder: 'title' });
        const cols = blocks.length || 3;
        const colW = 11.7 / cols;
        blocks.forEach((b, i) => {
          const text = strip(b.content);
          const lines = text.split('\n').filter(Boolean);
          const x = 0.8 + i * colW;
          if (lines[0]) slide.addText(lines[0], { x, y: 2.0, w: colW - 0.3, h: 1.5, fontSize: 48, bold: true, color: pal.accent1, align: 'center', isTextBox: true, margin: 0 });
          if (lines[1]) slide.addText(lines.slice(1).join('\n'), { x, y: 3.5, w: colW - 0.3, h: 1.0, fontSize: 14, color: isDark ? pal.lt2 : pal.dk2, align: 'center', isTextBox: true, margin: 0 });
        });

      } else if (cat === 'testimonial' || cat === 'testimonials') {
        blocks.forEach(b => {
          const slide = pres.addSlide({ masterName: 'CONTENT_SLIDE', sectionTitle: page.title });
          slide.addText('“' + strip(b.content) + '”', { x: 1.5, y: 1.5, w: 10.3, h: 4.0, fontSize: 22, italic: true, color: isDark ? pal.lt1 : pal.dk1, align: 'center', valign: 'middle', isTextBox: true, margin: 0 });
        });

      } else if (cat === 'pricing') {
        const slide = pres.addSlide({ masterName: 'CONTENT_SLIDE', sectionTitle: page.title });
        slide.addText(sec.customId || 'Pricing', { placeholder: 'title' });
        const cols = blocks.length || 3;
        const colW = (11.7 / cols) - 0.3;
        blocks.forEach((b, i) => {
          const x = 0.8 + i * (colW + 0.3);
          slide.addShape(pres.ShapeType.roundRect, { x, y: 1.5, w: colW, h: 4.8, fill: { color: isDark ? '2A2D3E' : 'F5F6FA' }, rectRadius: 0.15, line: { color: pal.accent1, width: 1 } });
          slide.addText(strip(b.content), { x: x + 0.2, y: 1.7, w: colW - 0.4, h: 4.4, fontSize: 13, color: isDark ? pal.lt1 : pal.dk1, isTextBox: true, margin: 0, valign: 'top' });
        });

      } else {
        const slide = pres.addSlide({ masterName: 'CONTENT_SLIDE', sectionTitle: page.title });
        const titleBlock = blocks.find(b => b.role === 'heading');
        slide.addText(titleBlock ? heading(titleBlock.content) : (sec.customId || 'Content'), { placeholder: 'title' });
        let y = 1.5;
        blocks.forEach(b => {
          if (b.role === 'heading') return;
          const text = strip(b.content);
          if (text) {
            const th = Math.min(text.split('\n').length * 0.35 + 0.3, 4);
            slide.addText(text, { x: 0.8, y, w: 11.7, h: th, fontSize: 14, color: isDark ? pal.lt1 : pal.dk1, isTextBox: true, margin: 0, valign: 'top' });
            y += th + 0.2;
          }
        });
      }
    });
  });

  if (!outputPath) {
    outputPath = inputPath.replace(/\.(safestudio|json)$/i, '') + '.pptx';
  }

  await pres.writeFile({ fileName: outputPath });
  console.log(`Created ${outputPath} (${slideCount} slides)`);

  // Apply theme if apply_theme.js is available
  const skillDir = process.env.PPTX_SKILL_DIR;
  if (skillDir) {
    try {
      const { applyTheme } = require(path.join(skillDir, 'scripts', 'apply_theme.js'));
      await applyTheme(outputPath, THEME);
      console.log('Theme applied');
    } catch (e) {
      console.log('Theme apply skipped:', e.message);
    }
  }
}

// CLI
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node safestudio-to-pptx.js input.safestudio [output.pptx]');
  console.log('  Set PPTX_SKILL_DIR env var to apply theme colors via apply_theme.js');
  process.exit(0);
}
convert(args[0], args[1]).catch(e => { console.error(e.message); process.exit(1); });
