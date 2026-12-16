create or replace function public.shadowing_focus_is_valid(value jsonb)
returns boolean
language sql
immutable
as $$
  select
    jsonb_typeof(value) = 'array'
    and jsonb_array_length(value) between 2 and 4
    and not exists (
      select 1
      from jsonb_array_elements(value) as item(value)
      where not (
        jsonb_typeof(item.value) = 'object'
        and item.value ? 'type'
        and item.value ? 'title'
        and (item.value ? 'targetText' or item.value ? 'target_text')
        and item.value ? 'description'
        and item.value->>'type' in (
          'linking',
          'reduction',
          'weak_form',
          'flap_t',
          'final_consonant',
          'assimilation',
          'contraction',
          'rhythm',
          'intonation',
          'chunking',
          'r_l',
          'th',
          'v_b',
          'schwa'
        )
        and btrim(item.value->>'title') <> ''
        and btrim(coalesce(item.value->>'targetText', item.value->>'target_text')) <> ''
        and btrim(item.value->>'description') <> ''
        and (
          not (item.value ? 'actualSound')
          or jsonb_typeof(item.value->'actualSound') = 'string'
        )
        and (
          not (item.value ? 'actual_sound')
          or jsonb_typeof(item.value->'actual_sound') = 'string'
        )
      )
    );
$$;

alter table public.listening_articles
  drop constraint if exists listening_articles_shadowing_focus_shape_check;

alter table public.listening_articles
  add constraint listening_articles_shadowing_focus_shape_check
  check (
    content_type <> 'shadowing'
    or public.shadowing_focus_is_valid(shadowing_focus)
  );
