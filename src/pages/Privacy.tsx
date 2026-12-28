import { Lettering } from '../components/ui';

/** Página pública: é o endereço informado ao Google como política de privacidade. */
export default function Privacy() {
  return (
    <div className="legal">
      <a href={import.meta.env.BASE_URL} aria-label="coalé"><Lettering /></a>
      <p className="slogan">Estantes que se encontram.</p>
      <h1>Privacidade</h1>
      <p className="muted">A coalé é uma estante pessoal para registrar leituras e ver o que os amigos estão lendo. Está em fase de testes fechados, com acesso por convite.</p>
      <h2>O que guardamos</h2>
      <ul>
        <li><b>Conta:</b> seu e-mail e o nome que você escolher. Se entrar com o Google, recebemos apenas nome, e-mail e foto do perfil; não acessamos contatos, arquivos nem qualquer outro dado da sua conta Google.</li>
        <li><b>Leituras:</b> os livros que você adiciona, o estado de cada um, datas, registros de leitura, metas, e o que você escreve em conversas, desafios e clubes dentro da coalé.</li>
      </ul>
      <h2>Quem vê</h2>
      <ul>
        <li>Você escolhe se o perfil é público, só para amigos ou privado, e pode esconder livros individualmente.</li>
        <li>As anotações dos seus registros de leitura são só suas. Em um desafio, os participantes veem o que você leu no período, sem as anotações e sem os livros que você escondeu.</li>
        <li>Seu e-mail nunca é mostrado a outras pessoas.</li>
        <li>Não vendemos dados, não exibimos anúncios e não usamos rastreadores de publicidade.</li>
      </ul>
      <h2>Onde ficam os dados</h2>
      <p>No Supabase (banco de dados e autenticação). As buscas de livros consultam Google Books, Open Library, Wikidata e BrasilAPI enviando somente o texto buscado.</p>
      <h2>Seus direitos</h2>
      <p>Você pode corrigir seus dados em “Perfil e privacidade” e pedir a exclusão da conta e de tudo o que está ligado a ela a qualquer momento, falando com quem convidou você ou com a administração da coalé.</p>
      <p className="muted small">Atualizado em dezembro de 2026.</p>
    </div>
  );
}
