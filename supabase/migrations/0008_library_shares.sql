-- Compartilhamento de biblioteca entre usuários
-- Cada dono pode gerar um link público ou compartilhar com um usuário específico

CREATE TABLE IF NOT EXISTS library_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  shared_with_id UUID REFERENCES auth.users(id) ON DELETE CASCADE, -- null = público por username
  permission TEXT NOT NULL DEFAULT 'view' CHECK (permission IN ('view', 'edit')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ON library_shares (owner_id);
CREATE INDEX ON library_shares (shared_with_id);

ALTER TABLE library_shares ENABLE ROW LEVEL SECURITY;

-- Dono pode ver e gerenciar seus compartilhamentos
CREATE POLICY "owner can manage" ON library_shares
  FOR ALL USING (auth.uid() = owner_id);

-- Usuário compartilhado pode ver o registro
CREATE POLICY "shared_with can view" ON library_shares
  FOR SELECT USING (auth.uid() = shared_with_id);

-- O perfil já controla visibilidade via library_privacy
-- (public = qualquer um, friends = apenas amigos, private = ninguém)
-- Esta tabela é para compartilhamentos explícitos adicionais

COMMENT ON TABLE library_shares IS 'Compartilhamentos explícitos de biblioteca entre usuários';
