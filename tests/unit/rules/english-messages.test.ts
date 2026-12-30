import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const folders: string[] = [];

type Text = { file: string; text: string };

const spanishLetter = /[áéíóúüñ¿¡]/;
// Left out: `con` is the prefix of a contact ID, `es` a plural ending, `base` part of base64 and `todo` an English word.
const spanishWords = new Set(
  (
    'al antes como cuando de del desde el ella ese eso esta este fue hay la las lo los muy para pero por que se según ser si sin sobre su sus un una uno y ya ' +
    'acceso archivada archivado archivo ayer cambio cambios canales carga carpeta cliente comando conectar congelada continuar contactos coincide coinciden corrige cuenta datos denegado deténlo diferencias distinto documentos ' +
    'encontrado esperaba esperadas estado etapa eventos existe expira falta faltan fecha fuente fuentes fuera hoy igual importado importar inesperada invalida invalido ' +
    'lista listo llavero manifiesto mes nada necesita ninguna ninguno notas nueva nuevas nuevo nuevos organizaciones pide problema problemas proyectos quedo recibe recibo respaldo responde restaurado restaura revisar ' +
    'seguimiento servidor sesion simulacro solicitud tareas terminar tomar traer uso vence vivo vocabulario volver vuelve'
  ).split(' '),
);

const exceptions: readonly Text[] = [
  { file: 'src/cli/manifest.ts', text: 'Importado de bitacora.md; ficha actualizada el ' },
  { file: 'src/cli/freeze.ts', text: String.raw`/^CONGELADA \d{4}-\d{2}-\d{2}: la fuente es DevOS$/` },
  { file: 'src/cli/freeze.ts', text: 'CONGELADA ' },
  { file: 'src/cli/freeze.ts', text: ': la fuente es DevOS' },
  { file: 'src/cli/check.ts', text: 'Seguimiento a ' },
  { file: 'src/server/mcp-door.ts', text: 'Run the cutover: draft, check and load one import manifest per engagement, then freeze the bitácoras.' },
];

function typescriptFiles(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const path = join(dir, entry);
      return statSync(path).isDirectory() ? typescriptFiles(path) : path.endsWith('.ts') ? [path] : [];
    });
}

function textsIn(source: string): string[] {
  const texts: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node) || ts.isRegularExpressionLiteral(node)) texts.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('scanned.ts', source, ts.ScriptTarget.Latest));
  return texts;
}

function isSpanish(text: string): boolean {
  const lower = text.toLowerCase();
  return spanishLetter.test(lower) || lower.includes('lang="es"') || lower.split(/[^\p{L}]+/u).some((word) => spanishWords.has(word));
}

function spanishTexts(base: string): Text[] {
  return ['src', 'tooling'].flatMap((folder) =>
    typescriptFiles(join(base, folder)).flatMap((path) =>
      textsIn(readFileSync(path, 'utf8'))
        .filter(isSpanish)
        .map((text) => ({ file: relative(base, path).split(sep).join('/'), text })),
    ),
  );
}

const same = (a: Text, b: Text): boolean => a.file === b.file && a.text === b.text;
const unlisted = (found: readonly Text[], allowed: readonly Text[]): Text[] => found.filter((entry) => !allowed.some((exception) => same(entry, exception)));
const unused = (found: readonly Text[], allowed: readonly Text[]): Text[] => allowed.filter((exception) => !found.some((entry) => same(entry, exception)));

function seeded(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  for (const folder of ['src', 'tooling']) mkdirSync(join(dir, folder));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('every message is in English (spec 020, FR-005 and FR-008)', () => {
  test('the rule bites: a Spanish message is reported with its file, with and without accents', () => {
    const dir = seeded({
      'src/cli/one.ts': "console.log('La configuración cambió');\nconsole.log(`Falta ${name} en la carpeta`);\n",
      'src/server/page.ts': 'export const page = `<html lang="es"><p>${name}</p>`;\n',
      'tooling/two.ts': "// un comentario no es un mensaje\nexport const text = 'No server at con_1, eng_2';\n",
    });
    expect(spanishTexts(dir)).toEqual([
      { file: 'src/cli/one.ts', text: 'La configuración cambió' },
      { file: 'src/cli/one.ts', text: 'Falta ' },
      { file: 'src/cli/one.ts', text: ' en la carpeta' },
      { file: 'src/server/page.ts', text: '<html lang="es"><p>' },
    ]);
  });

  test('the rule bites: an exception covers only its exact text in its file, and an unused one is reported', () => {
    const allowed = [{ file: 'src/a.ts', text: 'la fuente' }];
    expect(unlisted([{ file: 'src/b.ts', text: 'la fuente' }], allowed)).toHaveLength(1);
    expect(unlisted([{ file: 'src/a.ts', text: 'la fuente es' }], allowed)).toHaveLength(1);
    expect(unused([], allowed)).toEqual(allowed);
  });

  test('no text in src/ or tooling/ is in Spanish, except the listed ones', () => {
    expect(unlisted(spanishTexts(root), exceptions)).toEqual([]);
  });

  test('every exception still matches a text', () => {
    expect(unused(spanishTexts(root), exceptions)).toEqual([]);
  });
});
