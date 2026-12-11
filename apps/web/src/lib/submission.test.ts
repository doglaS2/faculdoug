import type { SubmissionFormResponse } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { acceptedLabel, choiceError, errorMessage, formatBytes, replaceWarning } from './submission';

const form = (over: Partial<SubmissionFormResponse> = {}): SubmissionFormResponse => ({
  supported: true,
  acceptedTypes: ['.pdf'],
  maxBytes: 10485760,
  maxFiles: 1,
  existingFiles: [],
  requiresSubmitForGrading: false,
  requiresStatement: false,
  statementText: null,
  statementOnSave: false,
  ...over,
});

describe('choiceError (passo Escolher)', () => {
  it('tipo fora da lista: mensagem exata de §12', () => {
    expect(choiceError(form(), { name: 'trabalho.zip', size: 10 })).toBe('Tipo de arquivo não aceito nesta tarefa.');
    expect(choiceError(form(), { name: 'TRABALHO.PDF', size: 10 })).toBeNull();
  });
  it('tipo com dois sufixos casa pelo fim do nome', () => {
    expect(choiceError(form({ acceptedTypes: ['.tar.gz'] }), { name: 'Codigo.TAR.GZ', size: 10 })).toBeNull();
    expect(choiceError(form({ acceptedTypes: ['.tar.gz'] }), { name: 'codigo.gz', size: 10 })).toBe('Tipo de arquivo não aceito nesta tarefa.');
  });
  it('lista vazia aceita qualquer tipo', () => {
    expect(choiceError(form({ acceptedTypes: [] }), { name: 'codigo.zip', size: 10 })).toBeNull();
  });
  it('tamanho acima de min(maxBytes, 100 MB)', () => {
    expect(choiceError(form(), { name: 'a.pdf', size: 10485761 })).toBe('O arquivo passa do tamanho máximo de 10 MB.');
    expect(choiceError(form({ maxBytes: -1 }), { name: 'a.pdf', size: 100 * 1024 * 1024 + 1 })).toBe('O arquivo passa do tamanho máximo de 100 MB.');
  });
  it('too_many_files: rascunho cheio e nome novo', () => {
    const full = form({ maxFiles: 3, acceptedTypes: [], existingFiles: ['a', 'b', 'c'] });
    expect(choiceError(full, { name: 'd.pdf', size: 1 })).toBe('A tarefa já tem o máximo de 3 arquivos. Remova um no Moodle antes de enviar.');
    expect(choiceError(full, { name: 'b', size: 1 })).toBeNull();
  });
});

describe('replaceWarning (passo Revisar)', () => {
  it('os quatro casos de §12', () => {
    expect(replaceWarning(form({ existingFiles: ['velho.pdf'] }), 'novo.pdf')).toBe('O arquivo atual no Moodle será substituído.');
    expect(replaceWarning(form({ maxFiles: 20, existingFiles: ['a.pdf'] }), 'a.pdf')).toBe('O arquivo "a.pdf" no Moodle será substituído.');
    expect(replaceWarning(form({ maxFiles: 20, existingFiles: ['a.pdf'] }), 'b.pdf')).toBe('O arquivo será adicionado aos que já estão no Moodle.');
    expect(replaceWarning(form(), 'novo.pdf')).toBeNull();
  });
});

describe('rótulos', () => {
  it('tipos aceitos e bytes', () => {
    expect(acceptedLabel([])).toBe('Qualquer tipo de arquivo');
    expect(acceptedLabel(['.pdf', '.docx'])).toBe('.pdf, .docx');
    expect(formatBytes(204800)).toBe('200 KB');
    expect(formatBytes(10485760)).toBe('10 MB');
    expect(formatBytes(1536 * 1024)).toBe('1,5 MB');
    expect(formatBytes(512)).toBe('512 bytes');
  });
  it('erro com o passo (§16), e not_persisted nomeado', () => {
    expect(errorMessage('not_persisted', 'verify')).toMatch(/not_persisted/);
    expect(errorMessage('upload_failed', 'upload')).toMatch(/upload/);
    expect(errorMessage('session_expired', 'upload')).toBe('Sua sessão do Moodle expirou. Entre de novo para continuar.');
    expect(errorMessage('xyz', null)).toBe('Não consegui concluir o envio. Nada foi reenviado.');
  });
});
