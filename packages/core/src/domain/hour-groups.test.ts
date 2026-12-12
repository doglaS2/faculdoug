// add-multi-course-curricula (design §5.3, §8.1): classe do grupo de horas pelo nome.
import { describe, expect, it } from 'vitest';
import hours from '../../../mock-unipampa/fixtures/guri/hours.json';
import { classifyHourGroup } from './hour-groups';

describe('classifyHourGroup', () => {
  it('os grupos do fixture de horas dão acee, I e II', () => {
    expect(hours.groups.map((g) => classifyHourGroup(g.grupo))).toEqual(['acee', 'I', 'II']);
  });

  it('grupos III e IV pelo nome; nome desconhecido dá null', () => {
    expect(classifyHourGroup('ACG - Grupo III - Atividades de Extensão')).toBe('III');
    expect(classifyHourGroup('ACG - Grupo IV - Atividades Culturais')).toBe('IV');
    expect(classifyHourGroup('Grupo Fictício')).toBeNull();
  });
});
