#!/usr/bin/env node
/**
 * safestudio-to-pdf.js — Convert a .safestudio project to a PDF file
 *
 * Usage:
 *   node safestudio-to-pdf.js input.safestudio [output.pdf]
 *
 * Reads a .safestudio JSON file and generates a PDF document.
 * Each section maps to content blocks; hero sections start new visual areas.
 *
 * Requires: pdfkit (npm install pdfkit)
 */

var PDFDocument = require('pdfkit');
var fs = require('fs');
var path = require('path');

var PALETTES = {
  indigo:  { brand: [99, 102, 241],  fg: [26, 28, 46],   fg2: [107, 114, 128], bg: [255, 255, 255] },
  blue:    { brand: [59, 130, 246],   fg: [30, 41, 59],   fg2: [100, 116, 139], bg: [255, 255, 255] },
  emerald: { brand: [16, 185, 129],   fg: [26, 46, 42],   fg2: [107, 114, 128], bg: [255, 255, 255] },
  rose:    { brand: [244, 63, 94],    fg: [46, 26, 30],   fg2: [107, 114, 128], bg: [255, 255, 255] },
  amber:   { brand: [245, 158, 11],   fg: [46, 42, 26],   fg2: [107, 114, 128], bg: [255, 255, 255] },
  cyan:    { brand: [6, 182, 212],    fg: [26, 46, 46],   fg2: [107, 114, 128], bg: [255, 255, 255] },
};

function strip(html) {
  return (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|li|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractHeading(html) {
  var m = (html || '').match(/<h([1-6])[^>]*>([\s\S]*?)<\/h[1-6]>/i);
  if (m) return { level: parseInt(m[1]), text: strip(m[2]) };
  return null;
}

function extractListItems(html) {
  var items = [];
  var liMatches = (html || '').match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
  liMatches.forEach(function(li) {
    var text = strip(li);
    if (text) items.push(text);
  });
  return items;
}

function extractTableRows(html) {
  var rows = [];
  var trMatches = (html || '').match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
  trMatches.forEach(function(tr) {
    var cells = [];
    var cellMatches = tr.match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi) || [];
    cellMatches.forEach(function(td) { cells.push(strip(td)); });
    if (cells.length > 0) rows.push(cells);
  });
  return rows;
}

function headingSizes(level) {
  switch (level) {
    case 1: return 28;
    case 2: return 22;
    case 3: return 18;
    case 4: return 16;
    default: return 14;
  }
}

function ensureSpace(doc, needed) {
  if (doc.y + needed > doc.page.height - 72) {
    doc.addPage();
  }
}

async function convert(inputPath, outputPath) {
  var raw = fs.readFileSync(inputPath, 'utf-8');
  var data = JSON.parse(raw);

  var pages;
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

  var theme = pages[0].theme || { palette: 'indigo' };
  var pal = PALETTES[theme.palette] || PALETTES.indigo;
  var docTitle = data.name || pages[0].title || 'Document';

  if (!outputPath) {
    outputPath = inputPath.replace(/\.(safestudio|json)$/i, '') + '.pdf';
  }

  var doc = new PDFDocument({
    size: 'A4',
    margins: { top: 72, bottom: 72, left: 72, right: 72 },
    info: {
      Title: docTitle,
      Author: 'Safe Studio',
      Creator: 'safestudio-to-pdf.js'
    },
    autoFirstPage: true,
    bufferPages: true
  });

  var stream = fs.createWriteStream(outputPath);
  doc.pipe(stream);

  var pageWidth = doc.page.width - 144; // content width (margins excluded)
  var isFirstPage = true;
  var sectionCount = 0;

  pages.forEach(function(page) {
    if (!isFirstPage) {
      doc.addPage();
    }
    isFirstPage = false;

    // Title page / page title
    doc.fontSize(32).fillColor(pal.brand).font('Helvetica-Bold');
    doc.text(page.title || 'Untitled', 72, 72, { width: pageWidth, align: 'left' });
    doc.moveDown(1.5);

    (page.sections || []).forEach(function(sec) {
      var blocks = sec.blocks || [];
      var layout = sec.layoutKey || 'text-full';

      // Skip nav/footer
      if (layout === 'nav-bar' || layout.startsWith('footer') || layout.startsWith('logo-bar')) return;

      sectionCount++;
      var isHero = layout.startsWith('hero') || layout.startsWith('cta');

      // Hero sections get extra spacing and centered title
      if (isHero && sectionCount > 1) {
        ensureSpace(doc, 120);
        doc.moveDown(1);
        // Draw a subtle divider
        var divY = doc.y;
        doc.strokeColor(200, 200, 200).lineWidth(0.5);
        doc.moveTo(72, divY).lineTo(72 + pageWidth, divY).stroke();
        doc.moveDown(1);
      }

      blocks.forEach(function(block) {
        var content = block.content || '';

        // Heading
        var h = extractHeading(content);
        if (h) {
          var hSize = headingSizes(h.level);
          ensureSpace(doc, hSize + 20);
          if (h.level <= 2) {
            doc.fontSize(hSize).fillColor(pal.brand).font('Helvetica-Bold');
          } else {
            doc.fontSize(hSize).fillColor(pal.fg).font('Helvetica-Bold');
          }
          doc.text(h.text, { width: pageWidth, align: isHero ? 'center' : 'left' });
          doc.moveDown(0.5);

          // Body after heading
          var afterH = content.replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/i, '').trim();
          var bodyAfter = strip(afterH);
          if (bodyAfter) {
            doc.fontSize(11).fillColor(pal.fg2).font('Helvetica');
            doc.text(bodyAfter, { width: pageWidth, align: isHero ? 'center' : 'left' });
            doc.moveDown(0.5);
          }
          return;
        }

        // List items
        var items = extractListItems(content);
        if (items.length > 0) {
          doc.fontSize(11).fillColor(pal.fg).font('Helvetica');
          items.forEach(function(item) {
            ensureSpace(doc, 16);
            doc.text('  •  ' + item, { width: pageWidth - 20, indent: 20 });
          });
          doc.moveDown(0.5);
          return;
        }

        // Tables
        if (/<table\b/i.test(content)) {
          var rows = extractTableRows(content);
          if (rows.length > 0) {
            var maxCols = rows.reduce(function(m, r) { return Math.max(m, r.length); }, 0);
            var colW = pageWidth / maxCols;
            ensureSpace(doc, rows.length * 20 + 10);

            rows.forEach(function(row, ri) {
              var rowY = doc.y;
              var maxH = 0;
              row.forEach(function(cell, ci) {
                var isHeader = ri === 0;
                doc.fontSize(isHeader ? 10 : 10)
                   .fillColor(isHeader ? pal.brand : pal.fg)
                   .font(isHeader ? 'Helvetica-Bold' : 'Helvetica');
                doc.text(cell, 72 + ci * colW + 4, rowY, { width: colW - 8, height: 60 });
              });
              // Move past the tallest cell
              doc.y = rowY + 18;
              // Draw row border
              doc.strokeColor(220, 220, 220).lineWidth(0.5);
              doc.moveTo(72, doc.y).lineTo(72 + pageWidth, doc.y).stroke();
              doc.y += 2;
            });
            doc.moveDown(0.5);
          }
          return;
        }

        // Blockquote
        var isQuote = /<blockquote/i.test(content);
        var text = strip(content);
        if (!text) return;

        ensureSpace(doc, 20);

        if (isQuote) {
          // Draw left border for blockquote
          var qY = doc.y;
          doc.fontSize(12).fillColor(pal.fg2).font('Helvetica-Oblique');
          doc.text('"' + text + '"', 92, qY, { width: pageWidth - 30, align: 'left' });
          var qEndY = doc.y;
          doc.strokeColor(pal.brand).lineWidth(2);
          doc.moveTo(80, qY).lineTo(80, qEndY).stroke();
          doc.moveDown(0.5);
        } else {
          doc.fontSize(11).fillColor(pal.fg).font('Helvetica');
          doc.text(text, { width: pageWidth });
          doc.moveDown(0.3);
        }
      });
    });
  });

  // Add page numbers
  var totalPages = doc.bufferedPageRange().count;
  for (var i = 0; i < totalPages; i++) {
    doc.switchToPage(i);
    doc.fontSize(9).fillColor(180, 180, 180).font('Helvetica');
    doc.text(
      (i + 1) + ' / ' + totalPages,
      72, doc.page.height - 50,
      { width: pageWidth, align: 'center' }
    );
  }

  doc.end();

  return new Promise(function(resolve) {
    stream.on('finish', function() {
      console.log('Created ' + outputPath + ' (' + sectionCount + ' sections, ' + totalPages + ' pages)');
      resolve();
    });
  });
}

// CLI
var args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node safestudio-to-pdf.js input.safestudio [output.pdf]');
  process.exit(0);
}
convert(args[0], args[1]).catch(function(e) { console.error(e.message); process.exit(1); });
