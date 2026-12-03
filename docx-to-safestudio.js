#!/usr/bin/env node
/**
 * docx-to-safestudio.js — Convert a .docx file to a .safestudio project
 *
 * Usage:
 *   node docx-to-safestudio.js input.docx [output.safestudio]
 *
 * Reads a Word document and generates a .safestudio JSON project.
 * Headings create section boundaries; body text, lists, tables, and images
 * map to blocks within each section.
 *
 * Requires: jszip (npm install jszip)
 */

const JSZip = require('jszip');
const fs = require('fs');
const path = require('path');

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function extractRuns(pNode) {
  // Extract text from <w:r> elements within a paragraph XML string
  var texts = [];
  var rMatches = pNode.match(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g) || [];
  for (var r of rMatches) {
    var tMatch = r.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    for (var t of tMatch) {
      var content = t.replace(/<[^>]+>/g, '');
      if (content) texts.push(content);
    }
  }
  return texts.join('');
}

function getParaStyle(pNode) {
  var m = pNode.match(/<w:pStyle\s+w:val="([^"]+)"/);
  return m ? m[1] : '';
}

function isBold(pNode) {
  return /<w:b[\s/>]/.test(pNode) && !/<w:b\s+w:val="(false|0)"/.test(pNode);
}

function isItalic(pNode) {
  return /<w:i[\s/>]/.test(pNode) && !/<w:i\s+w:val="(false|0)"/.test(pNode);
}

function isListItem(pNode) {
  return /<w:numId\s/.test(pNode);
}

function getListLevel(pNode) {
  var m = pNode.match(/<w:ilvl\s+w:val="(\d+)"/);
  return m ? parseInt(m[1]) : 0;
}

function headingLevel(style) {
  // Match Heading1..Heading9 or heading 1..heading 9
  var m = style.match(/^[Hh]eading\s*(\d)$/);
  if (m) return parseInt(m[1]);
  // Also match TOCHeading, Title, Subtitle
  if (/^Title$/i.test(style)) return 1;
  if (/^Subtitle$/i.test(style)) return 2;
  return 0;
}

function hasImage(pNode) {
  return /<a:blip\s/.test(pNode) || /<w:drawing\b/.test(pNode);
}

function getImageRid(pNode) {
  var m = pNode.match(/r:embed="(rId\d+)"/);
  return m ? m[1] : null;
}

async function convert(inputPath, outputPath) {
  var data = fs.readFileSync(inputPath);
  var zip = await JSZip.loadAsync(data);

  // Parse relationships to find image targets
  var relsFile = zip.file('word/_rels/document.xml.rels');
  var imageMap = {}; // rId -> filename
  if (relsFile) {
    var relsXml = await relsFile.async('string');
    var relMatches = relsXml.match(/<Relationship\b[^>]+>/g) || [];
    for (var rel of relMatches) {
      var idM = rel.match(/Id="(rId\d+)"/);
      var targetM = rel.match(/Target="([^"]+)"/);
      var typeM = rel.match(/Type="[^"]*\/image"/);
      if (idM && targetM && typeM) {
        imageMap[idM[1]] = targetM[1];
      }
    }
  }

  // Parse document.xml
  var docFile = zip.file('word/document.xml');
  if (!docFile) {
    console.error('No word/document.xml found');
    process.exit(1);
  }
  var docXml = await docFile.async('string');

  // Extract all paragraphs
  var paraMatches = docXml.match(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g) || [];

  // Build sections from headings
  var sections = [];
  var currentSection = null;
  var pendingList = [];

  function flushList() {
    if (pendingList.length === 0) return;
    var html = '<ul>' + pendingList.map(function(li) { return '<li>' + escHtml(li) + '</li>'; }).join('') + '</ul>';
    if (currentSection) {
      currentSection.blocks.push({ role: 'text', content: html });
    }
    pendingList = [];
  }

  function ensureSection(title, level) {
    flushList();
    var layout = level <= 1 ? 'hero-centered' : 'text-full';
    currentSection = {
      customId: 'section' + (sections.length + 1),
      layoutKey: layout,
      blocks: []
    };
    if (title) {
      var tag = level <= 1 ? 'h1' : 'h' + Math.min(level, 6);
      currentSection.blocks.push({ role: 'heading', content: '<' + tag + '>' + escHtml(title) + '</' + tag + '>' });
    }
    sections.push(currentSection);
  }

  for (var para of paraMatches) {
    var style = getParaStyle(para);
    var text = extractRuns(para).trim();
    var level = headingLevel(style);

    if (level > 0 && text) {
      // New section at each heading
      ensureSection(text, level);
      continue;
    }

    // Ensure we have at least one section
    if (!currentSection) {
      ensureSection('', 1);
    }

    // Handle images
    if (hasImage(para)) {
      var rid = getImageRid(para);
      var imgNote = rid && imageMap[rid] ? '[Image: ' + imageMap[rid].split('/').pop() + ']' : '[Image]';
      currentSection.blocks.push({ role: 'media', content: '<p><em>' + escHtml(imgNote) + '</em></p>' });
      continue;
    }

    // Handle list items
    if (isListItem(para) && text) {
      pendingList.push(text);
      continue;
    }

    // Flush any pending list before non-list content
    flushList();

    // Skip empty paragraphs
    if (!text) continue;

    // Bold short paragraphs might be inline headings
    if (isBold(para) && text.length < 80) {
      currentSection.blocks.push({ role: 'heading', content: '<h3>' + escHtml(text) + '</h3>' });
    } else {
      var tag2 = isItalic(para) ? '<p><em>' + escHtml(text) + '</em></p>' : '<p>' + escHtml(text) + '</p>';
      currentSection.blocks.push({ role: 'text', content: tag2 });
    }
  }

  // Flush trailing list
  flushList();

  // Handle tables — extract from document body
  var tableMatches = docXml.match(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g) || [];
  for (var tbl of tableMatches) {
    var rows = tbl.match(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g) || [];
    if (rows.length === 0) continue;
    var tableHtml = '<table>';
    rows.forEach(function(row, ri) {
      var cells = row.match(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g) || [];
      var tag3 = ri === 0 ? 'th' : 'td';
      tableHtml += '<tr>';
      cells.forEach(function(cell) {
        var cellParas = cell.match(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g) || [];
        var cellText = cellParas.map(function(cp) { return extractRuns(cp).trim(); }).filter(Boolean).join(' ');
        tableHtml += '<' + tag3 + '>' + escHtml(cellText) + '</' + tag3 + '>';
      });
      tableHtml += '</tr>';
    });
    tableHtml += '</table>';
    // Add table to a section
    if (!currentSection) ensureSection('', 1);
    currentSection.blocks.push({ role: 'text', content: tableHtml });
  }

  // Detect layout: if a section has 3-6 short blocks, make it features
  sections.forEach(function(sec) {
    var textBlocks = sec.blocks.filter(function(b) { return b.role === 'text'; });
    var avgLen = textBlocks.length > 0
      ? textBlocks.reduce(function(s, b) { return s + b.content.replace(/<[^>]+>/g, '').length; }, 0) / textBlocks.length
      : 0;
    if (textBlocks.length >= 3 && textBlocks.length <= 6 && avgLen < 120 && sec.layoutKey !== 'hero-centered') {
      sec.layoutKey = 'features-3col';
    }
  });

  // Extract title from core.xml
  var title = path.basename(inputPath, path.extname(inputPath));
  var coreFile = zip.file('docProps/core.xml');
  if (coreFile) {
    var coreXml = await coreFile.async('string');
    var titleMatch = coreXml.match(/<dc:title>([\s\S]*?)<\/dc:title>/);
    if (titleMatch && titleMatch[1].trim()) title = titleMatch[1].trim();
  }

  // Set first section to hero if it doesn't already have a heading
  if (sections.length > 0 && sections[0].layoutKey === 'text-full' && sections[0].blocks.length <= 2) {
    sections[0].layoutKey = 'hero-centered';
  }

  var project = {
    type: 'project',
    version: 1,
    name: title,
    pages: [{
      title: title,
      slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      theme: { palette: 'indigo', bg: 'dark' },
      sections: sections,
      seo: { title: title }
    }]
  };

  if (!outputPath) {
    outputPath = inputPath.replace(/\.docx$/i, '') + '.safestudio';
  }

  fs.writeFileSync(outputPath, JSON.stringify(project, null, 2));
  console.log('Created ' + outputPath + ' (' + sections.length + ' sections from ' + paraMatches.length + ' paragraphs)');
}

// CLI
var args = process.argv.slice(2);
if (args.length === 0) {
  console.log('Usage: node docx-to-safestudio.js input.docx [output.safestudio]');
  process.exit(0);
}
convert(args[0], args[1]).catch(function(e) { console.error(e.message); process.exit(1); });
