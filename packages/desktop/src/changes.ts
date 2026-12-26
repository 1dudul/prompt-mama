import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { scanWorkspaceDirectory } from './scanner';

export interface Replacement { path: string; before: string; after: string }
interface PlannedFile { path: string; original: string; updated: string; mode: number }

// No shell, arbitrary paths or line-number guessing. Each edit must match a unique original range.
export async function planChanges(root: string, edits: Replacement[], revisions: Record<string,string>): Promise<PlannedFile[]> {
  if (!Array.isArray(edits) || !edits.length || edits.length > 40) throw new Error('Invalid edit count');
  const scan = await scanWorkspaceDirectory(root);
  const result: PlannedFile[] = [];
  for (const file of new Set(edits.map(e => e.path))) {
    const entry = scan.files.find(f => f.path === file);
    if (!entry || !entry.revision || entry.revision !== revisions[file] || entry.size > 81920 ||
      !/\.(?:[cm]?[jt]sx?|vue|svelte|py|rs|go|java|kt|dart|swift|php|rb|cs|c|cpp|h|hpp|v|sv|vhd|vhdl|sql|html|css|scss|sh)$/i.test(file)) {
      throw new Error('Refresh required · 文件已改动或不在可编辑范围内: ' + file);
    }
    const target = path.join(root,file);
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || fs.realpathSync(target) !== target) throw new Error('Invalid file: ' + file);
    const original = fs.readFileSync(target,'utf8');
    if (original.includes('\u0000') || original.includes('\uFFFD')) throw new Error('Expected UTF-8: ' + file);
    const eol = original.includes('\r\n') ? '\r\n' : '\n';
    const ranges = edits.filter(e => e.path === file).map(edit => {
      if (typeof edit.before !== 'string' || !edit.before.trim() || typeof edit.after !== 'string') throw new Error('Invalid replacement');
      const before = edit.before.replace(/\r?\n/g,eol), after = edit.after.replace(/\r?\n/g,eol);
      const offset = original.indexOf(before);
      if (offset < 0 || original.lastIndexOf(before) !== offset) throw new Error('Expected one exact match · 无法唯一定位改动: ' + file);
      return {offset,end:offset+before.length,after};
    }).sort((a,b) => b.offset-a.offset);
    let updated = original, boundary = original.length;
    for (const edit of ranges) {
      if (edit.end > boundary) throw new Error('Overlapping edits · 修改范围重叠');
      updated = updated.slice(0,edit.offset) + edit.after + updated.slice(edit.end);
      boundary = edit.offset;
    }
    if (updated !== original) result.push({path:target,original,updated,mode:stat.mode});
  }
  if (!result.length) throw new Error('No changes · 没有改动');
  return result;
}

function replaceFile(file: PlannedFile, expect: string, content: string) {
  const temp = file.path + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp,content,{mode:file.mode,flag:'wx'});
  try {
    if (fs.realpathSync(file.path) !== file.path || fs.readFileSync(file.path,'utf8') !== expect) {
      throw new Error('File changed during review · 文件已变化: '+file.path);
    }
    fs.renameSync(temp,file.path);
  } finally { fs.rmSync(temp,{force:true}); }
}

export function writeChanges(files: PlannedFile[]) {
  const done: PlannedFile[] = [];
  try {
    for (const file of files) {
      replaceFile(file,file.original,file.updated);
      done.push(file);
    }
  } catch (error) {
    for (const file of done.reverse()) replaceFile(file,file.updated,file.original);
    throw error;
  }
}
