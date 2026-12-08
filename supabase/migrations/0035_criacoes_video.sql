-- Fase 4 · etapa 9: vídeo no chat. O roteiro e as imagens ficam no servidor;
-- o PC monta o .webm em memória e só grava em D: quando o dono clica "Salvar vídeo".

do $$
declare nome text;
begin
  for nome in
    select conname from pg_constraint
     where conrelid = 'public.creations'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.creations drop constraint %I', nome);
  end loop;
  alter table public.creations add constraint creations_kind_check
    check (kind in ('imagem', 'video'));
end $$;

do $$
declare nome text;
begin
  for nome in
    select conname from pg_constraint
     where conrelid = 'public.creations'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.creations drop constraint %I', nome);
  end loop;
  alter table public.creations add constraint creations_status_check
    check (status in ('gerando', 'roteiro', 'montando', 'pronta', 'erro'));
end $$;

alter table public.creations add column if not exists roteiro jsonb;

update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'video/webm'],
       file_size_limit = 62914560
 where id = 'criacoes';

drop policy if exists criacoes_dono_atualizar on storage.objects;
create policy criacoes_dono_atualizar on storage.objects for update to authenticated
  using (bucket_id = 'criacoes' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'criacoes' and (storage.foldername(name))[1] = (select auth.uid())::text);
