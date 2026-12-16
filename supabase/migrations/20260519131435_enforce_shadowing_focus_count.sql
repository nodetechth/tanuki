update public.listening_articles
set shadowing_focus = jsonb_build_array(
  jsonb_build_object(
    'type', 'weak_form',
    'title', 'I want to の弱形',
    'targetText', 'I want to share',
    'actualSound', 'アイ ワント トゥーではなく、アイワナに近く弱くつなげる',
    'description', 'want to は自然な会話で短く弱くなり、次の動詞へつながります。'
  ),
  jsonb_build_object(
    'type', 'linking',
    'title', 'replied this のリンキング',
    'targetText', 'replied this',
    'actualSound', 'リプライド ディスではなく、リプライディスに近い',
    'description', '語末の d と次の th が近くなり、単語の境目がなめらかになります。'
  ),
  jsonb_build_object(
    'type', 'rhythm',
    'title', '内容語の強弱リズム',
    'targetText', 'choose the strongest example',
    'actualSound', 'choose / strongest / example を中心に強く読む',
    'description', '意味を持つ語を強く、the などの機能語を軽く読むと自然なリズムになります。'
  )
)
where id = 'shadowing-ui-sample-project-reply';

update public.listening_articles
set shadowing_focus = jsonb_build_array(
  jsonb_build_object(
    'type', 'linking',
    'title', 'world are のリンキング',
    'targetText', 'world are',
    'actualSound', 'ワールド アーではなく、ワールダーに近い',
    'description', '語末の子音と次の母音がつながり、ひとまとまりに聞こえます。'
  ),
  jsonb_build_object(
    'type', 'weak_form',
    'title', 'are preparing の弱形',
    'targetText', 'are preparing',
    'actualSound', 'アーを強く読まず、短く軽く読む',
    'description', 'be動詞は文中で弱くなり、後ろの動詞を目立たせます。'
  ),
  jsonb_build_object(
    'type', 'chunking',
    'title', '意味のかたまり',
    'targetText', 'In some places',
    'actualSound', 'In some places で短く区切る',
    'description', '前置きのかたまりを一度で読み、次の主語へ自然につなげます。'
  )
)
where id = 'local-news-heat-plan';

update public.listening_articles
set shadowing_focus = jsonb_build_array(
  jsonb_build_object(
    'type', 'linking',
    'title', 'useful when のリンキング',
    'targetText', 'useful when',
    'actualSound', 'ユースフル ウェンではなく、ユースフルウェンに近い',
    'description', '語末と次の語を切りすぎず、なめらかにつなげます。'
  ),
  jsonb_build_object(
    'type', 'reduction',
    'title', 'and no の消失・脱落',
    'targetText', 'and no clear decision',
    'actualSound', 'and の d を弱くし、アンノーに近く読む',
    'description', 'and は速い発話で短くなり、後ろの語へつながりやすくなります。'
  ),
  jsonb_build_object(
    'type', 'chunking',
    'title', '目的を示すかたまり',
    'targetText', 'what should happen next',
    'actualSound', 'what should / happen next のように意味で区切る',
    'description', '長い文でも意味のかたまりで区切ると、聞き取りやすくなります。'
  )
)
where id = 'meeting-with-clear-purpose';

update public.listening_articles
set shadowing_focus = jsonb_build_array(
  jsonb_build_object(
    'type', 'weak_form',
    'title', 'start the の弱形',
    'targetText', 'start the day',
    'actualSound', 'the を強く読まず、短く軽く読む',
    'description', 'the は文中で弱くなり、start と day の内容語を目立たせます。'
  ),
  jsonb_build_object(
    'type', 'linking',
    'title', 'open social のリンキング',
    'targetText', 'open social media',
    'actualSound', 'open social を切りすぎず、なめらかにつなげる',
    'description', '単語ごとに区切らず、自然な流れで読む練習になります。'
  ),
  jsonb_build_object(
    'type', 'rhythm',
    'title', '列挙のリズム',
    'targetText', 'read messages, open social media, and look at the news',
    'actualSound', 'read / open / look を中心にリズムを作る',
    'description', '列挙では動詞をそろえて強く読むと、文全体が整理されて聞こえます。'
  )
)
where id = 'morning-routine-reset';

alter table public.listening_articles
  drop constraint if exists listening_articles_shadowing_focus_count_check;

alter table public.listening_articles
  add constraint listening_articles_shadowing_focus_count_check
  check (
    content_type <> 'shadowing'
    or (
      jsonb_typeof(shadowing_focus) = 'array'
      and jsonb_array_length(shadowing_focus) between 2 and 4
    )
  );
