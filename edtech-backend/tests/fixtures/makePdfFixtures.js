// Builds small PDFs in memory for the structure-detection tests, so no binary
// fixtures live in the repo. pdf-lib cannot write encrypted PDFs, so the
// password path is tested by stubbing the loader instead (see the test file).
import { PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts } from 'pdf-lib';

async function blankPdf(pageCount) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) doc.addPage([300, 400]);
  return doc;
}

// Writes a bookmark tree. Each node: { title, page (1-based), children? }.
function attachOutline(doc, nodes) {
  const { context } = doc;
  const pages = doc.getPages();
  const rootRef = context.nextRef();

  const build = (list, parentRef) => {
    const refs = list.map(() => context.nextRef());
    list.forEach((node, i) => {
      const dict = context.obj({
        Title: PDFString.of(node.title),
        Parent: parentRef,
        Dest: [pages[node.page - 1].ref, PDFName.of('Fit')],
      });
      if (i > 0) dict.set(PDFName.of('Prev'), refs[i - 1]);
      if (i < list.length - 1) dict.set(PDFName.of('Next'), refs[i + 1]);
      if (node.children?.length) {
        const kids = build(node.children, refs[i]);
        dict.set(PDFName.of('First'), kids.first);
        dict.set(PDFName.of('Last'), kids.last);
        dict.set(PDFName.of('Count'), PDFNumber.of(node.children.length));
      }
      context.assign(refs[i], dict);
    });
    return { first: refs[0], last: refs[refs.length - 1] };
  };

  const top = build(nodes, rootRef);
  context.assign(
    rootRef,
    context.obj({
      Type: 'Outlines',
      First: top.first,
      Last: top.last,
      Count: PDFNumber.of(nodes.length),
    }),
  );
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
}

// 40 pages; chapters at 1 / 15 / 30; two topics under the first chapter.
export async function withOutline() {
  const doc = await blankPdf(40);
  attachOutline(doc, [
    {
      title: 'Chapter 1: Real Numbers',
      page: 1,
      children: [
        { title: 'Euclid division lemma', page: 3 },
        { title: 'Fundamental theorem of arithmetic', page: 8 },
      ],
    },
    { title: 'Chapter 2: Polynomials', page: 15 },
    { title: 'Chapter 3: Linear Equations', page: 30 },
  ]);
  return Buffer.from(await doc.save());
}

// 40 pages, no outline, no table of contents.
export async function plain() {
  return Buffer.from(await (await blankPdf(40)).save());
}

// One blank page.
export async function empty() {
  return Buffer.from(await (await blankPdf(1)).save());
}

// 20 pages, no outline. Page 2 is a table of contents whose printed numbers
// run 1,4,7,10,13; the chapters really open on PDF pages 4,7,10,13,16, so the
// front-matter offset is 3.
export async function withTocNoOutline() {
  const doc = await blankPdf(20);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const titles = ['Chemical Reactions', 'Acids and Bases', 'Metals', 'Carbon Compounds', 'Life Processes'];
  const pages = doc.getPages();

  pages[1].drawText('Contents', { x: 20, y: 360, size: 14, font });
  titles.forEach((title, i) => {
    pages[1].drawText(`Chapter ${i + 1} ${title} .......... ${1 + i * 3}`, {
      x: 20,
      y: 330 - i * 20,
      size: 10,
      font,
    });
    pages[3 + i * 3].drawText(`Chapter ${i + 1} ${title}`, { x: 20, y: 360, size: 20, font });
  });
  return Buffer.from(await doc.save());
}

// 3 pages, no outline. Page 1 has one large heading near the top and smaller
// body text beneath it.
export async function withHeadingNoOutline() {
  const doc = await blankPdf(3);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [first] = doc.getPages();
  first.drawText('Metals and Non-metals', { x: 20, y: 360, size: 20, font });
  for (let i = 0; i < 6; i += 1) {
    first.drawText(`Body line ${i + 1} about the properties of metals.`, { x: 20, y: 300 - i * 20, size: 10, font });
  }
  return Buffer.from(await doc.save());
}

// One chapter split into numbered sections: the shape a folder import meets
// when the admin has already cut the book into per-chapter PDFs.
export async function chapterWithSections() {
  const doc = await blankPdf(6);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  pages[0].drawText('Metals and Non-metals', { x: 20, y: 360, size: 20, font });
  const sections = [
    [1, '3.1 Physical Properties'],
    [3, '3.2 Chemical Properties'],
    [5, '3.3 Corrosion'],
  ];
  for (const [index, title] of sections) {
    pages[index].drawText(title, { x: 20, y: 360, size: 10, font });
  }
  for (const page of pages) {
    for (let i = 0; i < 6; i += 1) {
      page.drawText(`Body line ${i + 1} about the properties of metals.`, { x: 20, y: 300 - i * 20, size: 10, font });
    }
  }
  return Buffer.from(await doc.save());
}
