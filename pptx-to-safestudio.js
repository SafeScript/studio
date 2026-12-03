#!/usr/bin/env node
/**
 * pptx-to-safestudio.js — Convert a .pptx file to a .safestudio project
 *
 * Usage:
 *   node pptx-to-safestudio.js input.pptx [output.safestudio]
 *
 * Reads a PowerPoint file and generates a .safestudio JSON project.
 * Each slide maps to a section; theme colors are detected and mapped.
 *
 * Requires: jszip (npm install jszip)
 */

const JSZip = require('jszip');
const fs = require('fs');
const path = require('path');

const PALETTES = {
  indigo:  { accent1:'6366F1', accent2:'8B5CF6', accent3:'A78BFA', accent4:'818CF8', accent5:'C4B5FD', accent6:'4F46E5' },
  blue:    { accent1:'3B82F6', accent2:'60A5FA', accent3:'93C5FD', accent4:'2563EB', accent5:'BFDBFE', accent6:'1D4ED8' },
  emerald: { accent1:'10B981', accent2:'34D399', accent3:'6EE7B7', accent4:'059669', accent5:'A7F3D0', accent6:'047857' },
  rose:    { accent1:'F43F5E', accent2:'FB7185', accent3:'FDA4AF', accent4:'E11D48', accent5:'FECDD3', accent6:'BE123C' },
  amber:   { accent1:'F59E0B', accent2:'FBBF24', accent3:'FCD34D', accent4:'D97706', accent5:'FDE68A', accent6:'B45309' },
  cyan:    { accent1:'06B6D4', accent2:'22D3EE', accent3:'67E8F9', accent4:'0891B2', accent5:'A5F3FC', accent6:'0E7490' },
};

function hexDist(a, b) {
  const r1 = parseInt(a.substr(0,2),16), g1 = parseInt(a.substr(2,2),16), b1 = parseInt(a.substr(4,2),16);
  const r2 = parseInt(b.substr(0,2),16), g2 = parseInt(b.substr(2,2),16), b2 = parseInt(b.substr(4,2),16);
  return Math.sqrt((r1-r2)**2 + (g1-g2)**2 + (b1-b2)**2);
}

function nearestPalette(hex) {
  hex = hex.replace('#','').toUpperCase();
  let best = 'indigo', bestD = Infinity;
  for (const [name, pal] of Object.entries(PALETTES)) {
    const d = hexDist(hex, pal.accent1);
    if (d < bestD) { bestD = d; best = name; }
  }
  return best;
}

function extractText(node, ns) {
  // Recursively extract text from XML string using regex
  const texts = [];
  const rMatches = node.match(/<a:r\b[^>]*>([\s\S]*?)<\/a:r>/g) || [];
  for (const r of rMatches) {
    const tMatch = r.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || [];
    for (const t of tMatch) {
      const content = t.replace(/<[^>]+>/g, '').trim();
      if (content) texts.push(content);
    }
  }
  return texts.join(' ');
}

function extractParagraphs(xml) {
  const paragraphs = [];
  const pMatches = xml.match(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g) || [];
  for (const p of pMatches) {
    const text = extractText(p);
    if (text.trim()) paragraphs.push(text.trim());
  }
  return paragraphs;
}

function detectSlideType(paragraphs, hasImage) {
  if (paragraphs.length === 0) return 'blank';
  const firstLen = paragraphs[0].length;
  const totalText = paragraphs.join(' ').length;

  // Title slide: 1-2 short paragraphs
  if (paragraphs.length <= 2 && totalText < 150) return 'hero';
  // Stats: mostly numbers
  const numCount = paragraphs.filter(p => /^\d[\d,.%$€£]+/.test(p.trim())).length;
  if (numCount >= 2) return 'stats';
  // Quote: starts with quote mark
  if (paragraphs[0].startsWith('"') || paragraphs[0].startsWith('“')) return 'testimonial';
  // Bullet list with title
  if (paragraphs.length >= 4) return 'features';
  // Default
  return 'text';
}

function slideToSection(paragraphs, slideIndex) {
  const type = detectSlideType(paragraphs, false);
  const section = { customId: 'slide' + (slideIndex + 1), blocks: [] };

  switch (type) {
    case 'hero': {
      section.layoutKey = 'hero-centered';
      if (paragraphs[0]) {
        section.blocks.push({ role: 'heading', content: '<h1>' + escHtml(paragraphs[0]) + '</h1>' });
      }
      if (paragraphs[1]) {
        section.blocks.push({ role: 'text', content: '<p>' + escHtml(paragraphs[1]) + '</p>' });
      }
      break;
    }
    case 'stats': {
      section.layoutKey = 'stats-3col';
      for (const p of paragraphs) {
        section.blocks.push({ role: 'text', content: '<p>' + escHtml(p) + '</p>' });
      }
      break;
    }
    case 'testimonial': {
      section.layoutKey = 'testimonial-centered';
      section.blocks.push({ role: 'text', content: '<blockquote>' + escHtml(paragraphs.join(' ')) + '</blockquote>' });
      break;
    }
    case 'features': {
      section.layoutKey = 'features-3col';
      if (paragraphs[0]) {
        section.blocks.push({ role: 'heading', content: '<h2>' + escHtml(paragraphs[0]) + '</h2>' });
      }
      for (let i = 1; i < paragraphs.length; i++) {
        section.blocks.push({ role: 'text', content: '<p>' + escHtml(paragraphs[i]) + '</p>' });
      }
      break;
    }
    default: {
      section.layoutKey = 'text-full';
      for (const p of paragraphs) {
        const isHeading = p.length < 60 && paragraphs.indexOf(p) === 0;
        if (isHeading) {
          section.blocks.push({ role: 'heading', content: '<h2>' + escHtml(p) + '</h2>' });
        } else {
          section.blocks.push({ role: 'text', content: '<p>' + escHtml(p) + '</p>' });
        }
      }
    }
  }

  return section;
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function convert(inputPath, outputPath) {
  const data = fs.readFileSync(inputPath);
  const zip = await JSZip.loadAsync(data);

  // Detect theme
  let palette = 'indigo';
  let bgMode = 'dark';
  const themeFile = zip.file('ppt/theme/theme1.xml');
  if (themeFile) {
    const themeXml = await themeFile.async('string');
    // Extract accent1 color
    const accentMatch = themeXml.match(/<a:accent1>\s*<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/);
    if (accentMatch) {
      palette = nearestPalette(accentMatch[1]);
    }
    // Check background - if dk1 is light, assume light mode
    const dk1Match = themeXml.match(/<a:dk1>\s*<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/);
    if (dk1Match) {
      const dk1 = dk1Match[1];
      const brightness = parseInt(dk1.substr(0,2),16) + parseInt(dk1.substr(2,2),16) + parseInt(dk1.substr(4,2),16);
      if (brightness > 384) bgMode = 'light';
    }
  }

  // Parse slides
  const slideFiles = [];
  zip.forEach((relativePath, file) => {
    const m = relativePath.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (m) slideFiles.push({ num: parseInt(m[1]), path: relativePath, file });
  });
  slideFiles.sort((a, b) => a.num - b.num);

  const sections = [];
  for (const sf of slideFiles) {
    const xml = await sf.file.async('string');
    // Extract all text bodies
    const bodies = xml.match(/<p:txBody>([\s\S]*?)<\/p:txBody>/g) || [];
    const allParagraphs = [];
    for (const b of bodies) {
      const paras = extractParagraphs(b);
      allParagraphs.push(...paras);
    }
    if (allParagraphs.length > 0) {
      sections.push(slideToSection(allParagraphs, sf.num - 1));
    }
  }

  // Extract presentation title
  const coreFile = zip.file('docProps/core.xml');
  let title = path.basename(inputPath, path.extname(inputPath));
  if (coreFile) {
    const coreXml = await coreFile.async('string');
    const titleMatch = coreXml.match(/<dc:title>([\s\S]*?)<\/dc:title>/);
    if (titleMatch && titleMatch[1].trim()) title = titleMatch[1].trim();
  }

  const project = {
    type: 'project',
    version: 1,
    name: title,
    pages: [{
      title: title,
      slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      theme: { palette, bg: bgMode },
      sections: sections,
      seo: { title: title }
    }]
  };

  if (!outputPath) {
    outputPath = inputPath.replace(/\.pptx$/i, '') + '.safestudio';
  }

  fs.writeFileSync(outputPath, JSON.stringify(project, null, 2));
  console.log(`Created ${outputPath} (${sections.length} sections from ${slideFiles.length} slides)`);
  console.log(`  Theme: ${palette} (${bgMode} mode)`);
}

// CLI
const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node pptx-to-safestudio.js input.pptx [output.safestudio]');
  process.exit(0);
}
convert(args[0], args[1]).catch(e => { console.error(e.message); process.exit(1); });
