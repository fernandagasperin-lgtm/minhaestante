export interface BadgeDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
}

export const BADGE_DEFINITIONS: Record<string, BadgeDefinition> = {
  first_book: { id: 'first_book', name: 'Primeira página', description: 'Terminou seu primeiro livro', icon: '📖' },
  ten_books: { id: 'ten_books', name: 'Dez livros', description: 'Terminou 10 livros', icon: '🏆' },
  week_streak: { id: 'week_streak', name: 'Semana completa', description: 'Leu os 7 dias de uma semana', icon: '🔥' },
  month_reader: { id: 'month_reader', name: 'Maratonista', description: 'Leu 20 ou mais dias em um mês', icon: '📅' },
  four_week_streak: { id: 'four_week_streak', name: 'Constância', description: 'Manteve ritmo por 4 semanas seguidas', icon: '⭐' },
  social_reader: { id: 'social_reader', name: 'Leitora social', description: 'Tem pelo menos 3 amigos', icon: '🤝' },
  duo_rhythm: { id: 'duo_rhythm', name: 'Ritmo em dupla', description: 'Manteve um pacto de leitura por 4 semanas', icon: '👯' },
};
