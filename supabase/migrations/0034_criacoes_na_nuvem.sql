-- Criações ficam num bucket privado; o PC só grava em D:\JARVIS\Criacoes\imagens quando o dono clica "Salvar imagem".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('criacoes', 'criacoes', false, 10485760, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists criacoes_dono_ler on storage.objects;
create policy criacoes_dono_ler on storage.objects for select to authenticated
  using (bucket_id = 'criacoes' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists criacoes_dono_gravar on storage.objects;
create policy criacoes_dono_gravar on storage.objects for insert to authenticated
  with check (bucket_id = 'criacoes' and (storage.foldername(name))[1] = (select auth.uid())::text);

alter table public.creations add column if not exists storage_path text;
