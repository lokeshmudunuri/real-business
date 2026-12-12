-- ============================================================================
-- Universal Digital Loyalty SaaS - Private Business Logo Storage Bucket
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'business-logos',
  'business-logos',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 2097152,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

create policy "business_logos_admin_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'business-logos'
    and public.is_business_admin((storage.foldername(name))[1]::uuid)
  );

create policy "business_logos_admin_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'business-logos'
    and public.is_business_admin((storage.foldername(name))[1]::uuid)
  );

create policy "business_logos_admin_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'business-logos'
    and public.is_business_admin((storage.foldername(name))[1]::uuid)
  );
