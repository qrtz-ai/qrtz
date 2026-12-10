import { useState } from 'react';
import {
  Button,
  Input,
  PlainList,
  SettingsSection,
  SnippetRow,
  Stack,
  Text,
} from '@qrtz/ui';

export type Snippet = { say: string; text: string };

/** The config's limits (packages/core/src/config.ts `talk.snippets`). */
export const MAX_SNIPPETS = 100;
const MAX_SAY = 60;
const MAX_TEXT = 2000;

/** "  My   Link " → "My Link": the cue as flow matches it (words, any case). */
export function cueOf(say: string): string {
  return say.trim().replace(/\s+/g, ' ');
}

/** Why a new snippet can't be added yet, or null when it can. */
export function snippetProblem(
  say: string,
  text: string,
  existing: Snippet[],
): string | null {
  const cue = cueOf(say);
  if (!cue || !text.trim()) return 'empty';
  // A cue that opens with punctuation ("@home") could only match as a whole dictation, so it isn't accepted.
  if (!/^[\p{L}\p{N}]/u.test(cue)) return 'start with a letter or number';
  if (existing.some((s) => cueOf(s.say).toLowerCase() === cue.toLowerCase()))
    return 'you already have that one';
  if (existing.length >= MAX_SNIPPETS) return `up to ${MAX_SNIPPETS} snippets`;
  return null;
}

/**
 * QRT-426: snippets on flow's page. Say the cue anywhere in a dictation ("my calendar link") and flow types the saved
 * text instead, exactly as written. Saved in `talk.snippets`; the host expands them after cleanup.
 */
export function SnippetsSection({
  snippets,
  onSave,
}: {
  snippets: Snippet[];
  onSave: (next: Snippet[]) => void;
}) {
  const [say, setSay] = useState('');
  const [text, setText] = useState('');
  const problem = snippetProblem(say, text, snippets);
  const add = () => {
    if (problem) return;
    onSave([...snippets, { say: cueOf(say), text: text.trim() }]);
    setSay('');
    setText('');
  };
  return (
    <SettingsSection
      title="snippets"
      description="say a short cue and flow types your saved text: a link, an address, a sign-off."
      data-testid="talk-snippets"
    >
      <Stack gap={1}>
        <Stack as="form" dir="row" gap={2} onSubmit={add}>
          <Input
            aria-label="say this"
            placeholder="my calendar link"
            value={say}
            maxLength={MAX_SAY}
            onChange={(e) => setSay(e.target.value)}
            data-testid="talk-snippet-say"
          />
          <Input
            aria-label="flow types"
            placeholder="https://cal.com/you"
            value={text}
            maxLength={MAX_TEXT}
            onChange={(e) => setText(e.target.value)}
            data-testid="talk-snippet-text"
          />
          <Button
            variant="secondary"
            type="submit"
            disabled={!!problem}
            data-testid="talk-snippet-add"
          >
            add
          </Button>
        </Stack>
        {problem && problem !== 'empty' ? (
          // QRT-433: a quiet caption right under the inputs, like the dictionary import's summary line.
          <Text
            variant="caption"
            muted
            role="status"
            data-testid="talk-snippet-problem"
          >
            {problem}
          </Text>
        ) : null}
      </Stack>
      {snippets.length ? (
        <PlainList label="snippets" data-testid="talk-snippet-list">
          {snippets.map((s, i) => (
            <SnippetRow
              // By position: an older config may hold two cues that differ only in case.
              key={i}
              say={s.say}
              text={s.text}
              onRemove={() => onSave(snippets.filter((_, j) => j !== i))}
            />
          ))}
        </PlainList>
      ) : null}
    </SettingsSection>
  );
}
