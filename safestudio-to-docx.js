#!/usr/bin/env node
/**
 * safestudio-to-docx.js — Convert a .safestudio project to a .docx file
 *
 * Usage:
 *   node safestudio-to-docx.js input.safestudio [output.docx]
 *
 * Reads a .safestudio JSON file and generates a Word document.
 * Each section maps to a document section with appropriate heading levels.
 *
 * Requires: docx (npm install docx)
 */

var docx = require('docx');
var fs = require('fs');
var path = require('path');

var Document = docx.Document;
var Packer = docx.Packer;
var Paragraph = docx.Paragraph;
var TextRun = docx.TextRun;
var HeadingLevel = docx.HeadingLevel;
var Table = docx.Table;
var TableRow = docx.TableRow;
var TableCell = docx.TableCell;
var WidthType = docx.WidthType;
var AlignmentType = docx.AlignmentType;
var BorderStyle = docx.BorderStyle;
var PageBreak = docx.PageBreak;

var PALETTES = {
  indigo:  { brand: '6366F1', fg: '1A1C2E', bg: 'FFFFFF' },
  blue:    { brand: '3B82F6', fg: '1E293B', bg: 'FFFFFF' },
  emerald: { brand: '10B981', fg: '1A2E2A', bg: 'FFFFFF' },
  rose:    { brand: 'F43F5E', fg: '2E1A1E', bg: 'FFFFFF' },
  amber:   { brand: 'F59E0B', fg: '2E2A1A', bg: 'FFFFFF' },
  cyan:    { brand: '06B6D4', fg: '1A2E2E', bg: 'FFFFFF' },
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

function hasTable(html) {
  return /<table\b/i.test(html || '');
}

function extractTableRows(html) {
  var rows = [];
  var trMatches = (html || '').match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
  trMatches.forEach(function(tr) {
    var cells = [];
    var cellMatches = tr.match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi) || [];
    cellMatches.forEach(function(td) {
      cells.push(strip(td));
    });
    if (cells.length > 0) rows.push(cells);
  });
  return rows;
}

function headingLevelMap(n) {
  switch (n) {
    case 1: return HeadingLevel.HEADING_1;
    case 2: return HeadingLevel.HEADING_2;
    case 3: return HeadingLevel.HEADING_3;
    case 4: return HeadingLevel.HEADING_4;
    case 5: return HeadingLevel.HEADING_5;
    case 6: return HeadingLevel.HEADING_6;
    default: return HeadingLevel.HEADING_2;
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

  var children = [];
  var isFirstPage = true;

  pages.forEach(function(page) {
    if (!isFirstPage) {
      // Page break between pages
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    isFirstPage = false;

    // Page title
    children.push(new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun({ text: page.title || 'Untitled', bold: true, size: 52, color: pal.brand })]
    }));
    children.push(new Paragraph({ text: '' })); // spacer

    (page.sections || []).forEach(function(sec) {
      var blocks = sec.blocks || [];
      var layout = sec.layoutKey || 'text-full';

      // Skip nav/footer sections
      if (layout === 'nav-bar' || layout.startsWith('footer') || layout.startsWith('logo-bar')) return;

      blocks.forEach(function(block) {
        var content = block.content || '';

        // Check for headings in HTML
        var h = extractHeading(content);
        if (h) {
          children.push(new Paragraph({
            heading: headingLevelMap(h.level),
            children: [new TextRun({ text: h.text, bold: true, color: pal.fg })]
          }));
          // Also extract body text after the heading
          var afterHeading = content.replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/i, '').trim();
          if (afterHeading) {
            var bodyText = strip(afterHeading);
            if (bodyText) {
              bodyText.split('\n').filter(Boolean).forEach(function(line) {
                children.push(new Paragraph({ children: [new TextRun({ text: line })] }));
              });
            }
          }
          return;
        }

        // Check for lists
        var listItems = extractListItems(content);
        if (listItems.length > 0) {
          listItems.forEach(function(item) {
            children.push(new Paragraph({
              bullet: { level: 0 },
              children: [new TextRun({ text: item })]
            }));
          });
          children.push(new Paragraph({ text: '' })); // spacer after list
          return;
        }

        // Check for tables
        if (hasTable(content)) {
          var rows = extractTableRows(content);
          if (rows.length > 0) {
            var maxCols = rows.reduce(function(m, r) { return Math.max(m, r.length); }, 0);
            var tableRows = rows.map(function(row, ri) {
              var cells = [];
              for (var ci = 0; ci < maxCols; ci++) {
                var cellText = row[ci] || '';
                cells.push(new TableCell({
                  children: [new Paragraph({
                    children: [new TextRun({ text: cellText, bold: ri === 0 })]
                  })],
                  width: { size: Math.floor(100 / maxCols), type: WidthType.PERCENTAGE }
                }));
              }
              return new TableRow({ children: cells });
            });
            children.push(new Table({ rows: tableRows, width: { size: 100, type: WidthType.PERCENTAGE } }));
            children.push(new Paragraph({ text: '' })); // spacer
          }
          return;
        }

        // Plain text / blockquote
        var text = strip(content);
        if (!text) return;

        var isBlockquote = /<blockquote/i.test(content);
        text.split('\n').filter(Boolean).forEach(function(line) {
          children.push(new Paragraph({
            children: [new TextRun({
              text: line,
              italics: isBlockquote || block.role === 'testimonial'
            })],
            indent: isBlockquote ? { left: 720 } : undefined // 0.5 inch indent for quotes
          }));
        });
        children.push(new Paragraph({ text: '' })); // spacer
      });
    });
  });

  var doc = new Document({
    creator: 'Safe Studio',
    title: docTitle,
    description: 'Exported from Safe Studio',
    styles: {
      default: {
        document: {
          run: { font: 'Calibri', size: 24, color: '333333' }
        },
        heading1: {
          run: { font: 'Calibri', size: 52, bold: true, color: pal.brand }
        },
        heading2: {
          run: { font: 'Calibri', size: 40, bold: true, color: pal.fg }
        },
        heading3: {
          run: { font: 'Calibri', size: 32, bold: true, color: pal.fg }
        }
      }
    },
    sections: [{
      properties: {
        page: {
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } // 1 inch margins
        }
      },
      children: children
    }]
  });

  if (!outputPath) {
    outputPath = inputPath.replace(/\.(safestudio|json)$/i, '') + '.docx';
  }

  var buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outputPath, buffer);
  console.log('Created ' + outputPath + ' (' + children.length + ' paragraphs)');
}

// CLI
var args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node safestudio-to-docx.js input.safestudio [output.docx]');
  process.exit(0);
}
convert(args[0], args[1]).catch(function(e) { console.error(e.message); process.exit(1); });
