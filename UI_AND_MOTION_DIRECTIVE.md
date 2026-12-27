# COMPLETE FRONTEND UI, VISUAL IDENTITY & MOTION DESIGN DIRECTIVE

## 0. YOUR ROLE AND THE DESIGN OBJECTIVE

You are building the complete frontend experience for a mobile-first flashcard learning game designed for College of Health Sciences students.

Your task is not simply to make the existing application functional. Your task is to give it a distinctive visual identity, exceptional interaction design, polished motion, and a coherent user experience across every screen and state.

The product should feel like a combination of:

- An editorially designed digital product.
- An indie game with personality.
- A playful internet-native study tool.
- A premium, carefully crafted productivity application.

The visual inspiration is the supplied Tally Pay reference:

https://tally-pay-five.vercel.app/

Use it as inspiration for visual confidence, composition, typography, spacing, and interface personality. Do not reproduce its layout, branding, or components directly.

### The central design philosophy

**Serious learning. Unserious personality. Exceptional execution.**

This is a study application, not a children's game. It must not look childish, overly colourful, cluttered, or like a generic gamified education template.

It should be goofy in its personality, not immature in its design.

Use:
- Unexpected composition.
- Strong typography.
- Editorial layouts.
- Quirky microcopy.
- Tactile interactive elements.
- Organic visual details.
- Playful but restrained animation.
- Intentional asymmetry.
- Generous whitespace.
- Interesting visual hierarchy.

Avoid:
- Generic SaaS dashboards.
- Excessive rounded cards.
- Random gradients.
- Excessive glassmorphism.
- Default shadcn styling.
- Generic purple AI-generated interfaces.
- Unnecessary charts.
- Emoji as interface icons.
- Excessive badges.
- Constant bouncing animations.
- Cartoon characters everywhere.
- Huge empty hero sections.
- Making every component look like a floating card.

The finished application should look designed, not assembled.

---

# 1. VISUAL IDENTITY

## 1.1 Colour palette

The primary identity is soft purple, white, and black, with acid lime as the unexpected accent.

Use these colour tokens consistently.

### Core colours

| Token | Hex | Purpose |
|---|---|---|
| Brand lavender | #B9A7F5 | Primary brand colour, active selections, highlights |
| Cloud white | #FDFCFF | Main application background |
| Deep ink | #19171F | Main text, dark surfaces, primary contrast |
| Acid lime | #C7F36B | Small but memorable accent |
| Lilac mist | #EDE7FF | Soft secondary surfaces |
| Deep lavender | #8D78DB | Hover states, deeper purple accents |
| Soft grey | #F0EDF5 | Secondary surfaces |
| Border grey | #E9E5EF | Dividers and subtle outlines |
| Muted pink | #E9A7BD | Occasional playful secondary accent |

### Semantic colours

| State | Colour |
|---|---|
| Success | #448B69 |
| Error | #D95C70 |
| Warning | #D8A64A |
| Information | #8D78DB |

### Colour distribution

Use approximately:

- 65% white and near-white.
- 20% lavender and lilac.
- 12% deep ink.
- 3% acid lime.

These are visual proportions, not rigid restrictions.

The application must remain predominantly light.

Do not use lime as a large background colour everywhere. It should be a surprise accent that attracts attention when used.

### Colour application rules

**White:**
- Main page backgrounds.
- Reading surfaces.
- Form surfaces.
- Study interfaces.
- Content-heavy areas.

**Lavender:**
- Primary brand moments.
- Selected cards.
- Progress indicators.
- Active navigation.
- Selected study packs.
- Important interactive states.

**Deep ink:**
- Main typography.
- Strong buttons.
- High-contrast panels.
- Important numbers.
- Primary actions.

**Acid lime:**
- Tiny visual interruptions.
- Streak indicators.
- Special achievement details.
- Important active states.
- Small decorative shapes.
- Occasional highlighted words.

Never sacrifice readability for colour experimentation.

## 1.2 Typography

I already have the font assets downloaded locally. I will provide their location.

You must inspect the provided font files before designing the final typography system.

Requirements:

1. Identify the actual font families and available weights.
2. Register the fonts using local `@font-face` declarations.
3. Do not download replacement fonts.
4. Do not use Google Fonts.
5. Avoid loading unnecessary font weights.
6. Establish a consistent typography scale.
7. Use the supplied font intentionally rather than applying it indiscriminately.

### Typography hierarchy

Create distinct typographic roles:

- Display: expressive, oversized headings.
- Heading: strong section titles.
- Subheading: smaller editorial headings.
- Body: highly readable content.
- Supporting: metadata and descriptions.
- Label: compact uppercase or small interface labels.
- Numeric: scores, countdowns, statistics, and progress.

Numbers should have a strong visual identity. Scores and countdowns must feel like part of the product's visual language, not ordinary text inserted into a card.

Use:
- Tight heading line-height.
- Comfortable body line-height.
- Deliberate letter spacing.
- Strong contrast between display and body sizes.
- Consistent numeric alignment.

Do not make every text element bold.

Use typography to create hierarchy instead of surrounding every piece of content with a box.

## 1.3 Shapes and geometry

The interface should combine structured geometry with occasional organic shapes.

Use:
- Clean rectangular content areas.
- Medium-radius interactive surfaces.
- Occasional large-radius feature surfaces.
- Thin borders.
- Offset decorative elements.
- Small circular indicators.
- Unusual cropped shapes.
- Organic liquid-like forms for selected interactions.

Do not make everything a pill.

Reserve fully rounded pills for:
- Small status indicators.
- Compact category labels.
- Selected filters.
- Tiny metadata.
- Some button variants.

Large content containers should have a more deliberate shape language.

## 1.4 Borders and shadows

Prefer borders over shadows.

Use:
- Thin, low-contrast borders.
- Stronger borders on selected elements.
- Very subtle shadows for elevation.
- More pronounced shadows only for floating overlays and important interactive objects.

Avoid the generic floating-card appearance where every component has a shadow.

---

# 2. ART DIRECTION AND PERSONALITY

The product needs a recognisable personality.

It should occasionally feel like the interface is joking with the student, but it must never interrupt learning or become annoying.

Examples of appropriate microcopy:

- "Your brain called. It wants another round."
- "Let's see what actually stuck."
- "You knew this yesterday. Allegedly."
- "A little academic violence."
- "The anatomy department is watching."
- "Not quite. Try again."
- "Okay, professor."
- "That one was suspiciously easy."
- "Your mistakes have been collected."
- "One more round won't hurt."
- "You're cooking."
- "Respectfully, revise this."

These are examples of tone, not mandatory copy.

Use context-aware copy. Do not randomly rotate jokes on every render.

### Personality rules

1. Keep the interface's primary instructions clear.
2. Place jokes in secondary copy, empty states, transitions, and result messages.
3. Do not make error messages insulting.
4. Do not use humour when explaining serious account or data errors.
5. Do not make the application feel like a children's game.
6. Avoid overusing exclamation marks.
7. Do not use emojis as substitutes for designed icons.

### Iconography

Use one consistent icon family, preferably Lucide or an existing project icon library.

Icons must:
- Have consistent stroke weights.
- Use consistent sizing.
- Align properly with text.
- Have clear hover and active states.
- Never be randomly mixed with emojis.

Use custom CSS/SVG illustrations for small decorative moments where they improve the visual identity.

---

# 3. GLOBAL APPLICATION STRUCTURE

Design the application mobile-first.

The desktop interface should feel like an intentional expansion of the mobile experience, not a stretched mobile screen.

### Global layout

The application should have:

- A consistent application shell.
- A responsive navigation system.
- A central content area.
- Consistent page gutters.
- A clear heading hierarchy.
- Shared interaction components.
- Reusable motion utilities.
- Consistent loading and empty states.

### Desktop navigation

Use a compact but distinctive sidebar or navigation rail.

Navigation should include the main destinations:

1. Home.
2. Study.
3. My Packs.
4. Department Library.
5. Mistakes.
6. Progress.
7. Settings.

Do not make the sidebar excessively wide.

The active destination should have a clear visual treatment using lavender, ink, or a restrained lime accent.

The navigation should feel integrated into the overall design.

Include a small identity area at the top and an unobtrusive user/profile area near the bottom.

### Mobile navigation

Use a bottom navigation bar for the most important destinations.

Prioritise:

- Home.
- Study.
- Packs.
- Progress.

Place secondary destinations inside an accessible More area or relevant contextual screens.

The bottom navigation must:
- Respect device safe areas.
- Remain visually compact.
- Have clear active states.
- Avoid covering content.
- Use both icon and label where space permits.

Do not force a desktop sidebar onto mobile.

### Global page transitions

Every major navigation transition should feel smooth.

Use:
- A subtle opacity transition.
- A small vertical movement.
- A restrained easing curve.
- Approximately 250–400ms for ordinary transitions.

Do not use dramatic transitions between every page.

The user should never feel that the interface is slowing them down.

---

# 4. MOTION DESIGN SYSTEM

Motion is a core part of the product's personality.

The application should feel tactile, smooth, responsive, slightly elastic, and alive.

However, animation must never interfere with studying, typing, or navigation.

## 4.1 Motion principles

Every animation must have a purpose.

Use motion to communicate:

- A state change.
- A successful action.
- A failed action.
- A new piece of information.
- A change in hierarchy.
- An interactive affordance.
- A transition between contexts.

Avoid motion that exists only because it looks interesting.

### Motion character

The desired character is:

- Smooth.
- Slightly elastic.
- Organic.
- Precise.
- Tactile.
- Playful.
- Confident.

It should feel polished rather than exaggerated.

## 4.2 Motion tokens

Use a shared motion system.

### Easing

Standard easing:

`cubic-bezier(0.22, 1, 0.36, 1)`

Spring-like easing:

`cubic-bezier(0.34, 1.56, 0.64, 1)`

Smooth reveal:

`cubic-bezier(0.16, 1, 0.3, 1)`

Exit easing:

`cubic-bezier(0.4, 0, 1, 1)`

### Duration

| Animation type | Duration |
|---|---:|
| Micro interaction | 120–180ms |
| Button feedback | 160–220ms |
| Small component transition | 220–350ms |
| Content reveal | 350–550ms |
| Major page transition | 350–500ms |
| Deliberate celebratory moment | 500–800ms |

Do not apply the longest duration to ordinary interactions.

## 4.3 Number pop-in animation

This is a mandatory global animation pattern.

Every important number in the application should have a smooth, staggered entrance when it first becomes visible or meaningfully changes.

Apply it to:

- Dashboard statistics.
- Total cards.
- Due cards.
- Correct answers.
- Incorrect answers.
- Accuracy percentages.
- Study streaks.
- Countdown values.
- Session timers.
- Personal best scores.
- Progress values.
- Result summaries.
- Exam countdowns.
- Weekly statistics.
- Pack card counts.

### Required behaviour

Numbers should:

1. Begin slightly smaller than their final size.
2. Start with reduced opacity.
3. Move upward subtly.
4. Appear with a smooth spring-like settle.
5. Stagger individual digits or grouped values.
6. Finish without bouncing excessively.

Suggested values:

- Initial scale: 0.88–0.94.
- Initial vertical offset: 10–16px.
- Stagger: 40–60ms.
- Duration: 350–500ms.

For a multi-digit number, use a masked digit transition or a carefully controlled character animation.

Do not animate the entire number in a way that causes layout shifts.

### Important implementation rule

Do not replay number animations on every React render.

Trigger them only when:
- The number first enters the viewport.
- A meaningful value changes.
- A result is newly calculated.
- A new dashboard session is loaded.

Do not continuously animate countdowns every second with a large entrance animation. Use a subtle update treatment for frequently changing timers.

## 4.4 Animated text swaps

Text changes should feel deliberate and smooth.

Use this for:
- Changing study instructions.
- Switching between question states.
- Result messages.
- Active timer labels.
- Selected filters.
- Confidence prompts.
- Dynamic empty-state copy.
- Progress messages.

### Animation behaviour

When text changes:

1. The outgoing text fades and moves slightly upward or downward.
2. The incoming text enters from the opposite direction.
3. Use a clipping or masking container where appropriate.
4. Keep the container dimensions stable.
5. Avoid visible layout jumps.

Recommended duration: 250–350ms.

Do not animate every paragraph or every ordinary sentence.

Do not use a typewriter animation for ordinary interface labels.

## 4.5 Gooey plus reveal

This is one of the application's signature interactions.

The plus control used for adding content should have a distinctive organic reveal.

### Initial state

A compact plus button.

### Hover state

- The button grows very slightly.
- The plus rotates subtly.
- The background responds with a soft colour transition.
- The shape feels tactile.

### Activation

When clicked:

1. The plus rotates toward a close/minus orientation.
2. The button expands.
3. Its shape transitions into an organic liquid-like surface.
4. The expanded content reveals itself.
5. The content fades and settles into place.
6. The icon transitions into the appropriate close state.

Use:
- CSS transforms.
- Border-radius transitions.
- Clipping or masking.
- SVG filters where appropriate.
- Opacity and transform.
- Carefully controlled shape morphing.

The effect should feel like a small organic blob opening into a menu or action panel.

Do not make the animation excessively gooey or slow.

The interaction must work on touch devices, not only on hover.

The expanded content must remain accessible to keyboard and screen-reader users.

## 4.6 Card-stack hover animation

This is another important signature interaction.

Use it for:
- Study pack previews.
- Flashcard deck previews.
- Featured study collections.
- Selected content groups.

### Resting state

Cards should appear stacked with small differences in:
- Vertical offset.
- Rotation.
- Depth.
- Layering.

The stack should feel like physical cards.

### Hover state

When the pointer enters:

- The cards separate slightly.
- Individual cards adjust their rotations.
- The top card lifts.
- Secondary cards move outward.
- The stack gains a small amount of depth.
- The movement settles smoothly.

Recommended duration: 350–450ms.

Use transforms rather than changing layout dimensions.

### Mobile behaviour

Hover is not available on touch devices.

Use an equivalent press or selected state:
- Slightly lift the stack.
- Reveal the card layers.
- Maintain clear tap behaviour.

Do not make the entire stack animation necessary for accessing its content.

## 4.7 Error-state shake

Every important invalid input state should have a controlled shake animation.

Examples:
- Incorrect answer.
- Invalid form field.
- Incorrect invite code.
- Invalid pasted card format.
- Failed validation.

### Behaviour

- Shake only the relevant component.
- Use small horizontal movements.
- Apply an error border or background transition.
- Show the error message with a subtle reveal.
- Stop immediately after the animation.

Suggested duration: 350–450ms.

Do not shake the entire page.

Do not shake continuously while the user is typing.

Do not use the shake as the only error indicator. Always provide a readable explanation.

## 4.8 Input clear and dissolve

When an input is cleared after a successful action or an explicit clear action, the content should dissolve rather than abruptly disappear.

### Behaviour

- Existing text fades.
- Text moves slightly upward.
- The content dissolves.
- The placeholder becomes visible.
- The input remains in its correct state.

The underlying input value should clear immediately.

Do not delay the user's ability to type again.

If necessary, use a visual overlay for the dissolve effect while keeping the native input fully functional.

## 4.9 Button motion

Buttons should feel tactile.

### Hover

- Slight elevation.
- Small colour transition.
- Subtle transform.
- Optional restrained shadow.

### Active/pressed

- Scale down slightly, approximately 0.97.
- Reduce elevation.
- Return smoothly.

### Focus

- Clearly visible focus treatment.
- Must work with keyboard navigation.

### Disabled

- Visually muted.
- No misleading hover animation.
- Clearly distinguishable from active buttons.

Avoid excessive bounce.

## 4.10 Flashcard motion

Flashcards are the most important interactive objects in the product.

Their motion must be particularly polished.

### Card entry

- The next card enters smoothly.
- Use a small directional movement.
- Fade and settle into position.
- Avoid a full-screen transition.

### Reveal

When the user reveals an answer:

- The question transitions out.
- The answer transitions into view.
- Use a controlled flip or directional reveal.
- Preserve text readability.
- Prevent the card from becoming visually disorienting.

### Correct/incorrect feedback

Correct:
- Subtle positive colour response.
- Small scale or lift.
- Optional brief success indicator.

Incorrect:
- Controlled local shake.
- Clear error treatment.
- Correct answer appears with a smooth reveal.

Do not make every answer trigger an elaborate celebration.

## 4.11 Loading and skeleton motion

Loading states should be calm.

Use:
- Subtle opacity pulses.
- Restrained shimmer.
- Skeleton shapes matching the final layout.
- Small organic loading details where appropriate.

Do not use a large spinning loader for every request.

Avoid skeletons that look nothing like the final screen.

## 4.12 Reduced motion and performance

Respect `prefers-reduced-motion`.

When reduced motion is enabled:
- Remove unnecessary transforms.
- Disable large card movements.
- Replace elaborate transitions with simple fades.
- Keep all functionality intact.

Performance requirements:
- Prefer transform and opacity.
- Avoid animating width, height, top, or left unnecessarily.
- Avoid expensive blur filters over large areas.
- Avoid JavaScript animation loops.
- Use `will-change` sparingly.
- Keep animations smooth on low-powered mobile devices.
- Avoid blocking user input during transitions.

Create reusable animation utilities and components instead of implementing every effect separately.

---

# 5. SCREEN-BY-SCREEN UI SPECIFICATION

Build every screen listed below.

Do not omit screens because they seem secondary.

## 5.1 Welcome / Landing screen

This is the first impression.

It should immediately communicate that this is a study game made for health-science students.

### Visual structure

Create a distinctive editorial hero.

Include:
- Product identity.
- A bold, memorable headline.
- A short explanation.
- Primary action to get started.
- Secondary sign-in action.
- A visual preview of flashcards.
- Small playful decorative elements.

The hero should not be a generic centred SaaS landing page.

Use asymmetry and strong typographic hierarchy.

A possible headline direction:

"Your exams are coming. Your cards are ready."

Or:

"Study like your grades depend on it."

The exact copy can be improved, but preserve the personality.

### Visual treatment

- White-dominant background.
- Lavender visual object or card-stack illustration.
- Ink typography.
- Small lime details.
- Interesting layout composition.

### Interactions

- CTA hover and press feedback.
- Card stack hover animation.
- Smooth transition to authentication.
- Subtle entrance animations.

### Mobile

Stack the composition vertically.

Keep the headline prominent.

Do not let decorative visuals push the main CTA too far down the page.

## 5.2 Authentication / Access screen

The application uses a department invite code rather than a complicated public registration flow.

The screen must explain access clearly.

Include:
- Welcome heading.
- Invite code input.
- Continue action.
- Recovery option.
- Clear explanation of department access.
- Friendly error handling.

### Invite code input

Design a high-quality input.

Requirements:
- Clear focus state.
- Proper character spacing where appropriate.
- Paste support.
- Validation feedback.
- Error shake on invalid submission.
- Loading state during verification.
- Clear success transition.

Do not make the invite code input look like an ordinary unstyled text field.

### Recovery

Provide the existing recovery process clearly.

Do not invent additional authentication mechanisms.

The recovery screen should:
- Explain what information is needed.
- Guide the user through the existing recovery flow.
- Provide success and failure states.
- Avoid exposing sensitive account information.

## 5.3 Home / Dashboard

The dashboard is the student's command centre.

It should be useful immediately.

### Header

Include:
- Greeting.
- Date or contextual message.
- Small profile/access area.
- A short, personality-driven supporting line.

Avoid an enormous greeting section.

### Primary study area

This should be the visual focus.

Include:
- A prominent Continue Studying action.
- Due card count.
- Suggested next study activity.
- Current study pack or last-used pack.
- Quick access to mistakes.

The primary CTA should be unmistakable.

### Statistics

Show relevant statistics:
- Cards studied.
- Current streak.
- Accuracy.
- Study sessions or progress.

Use large numbers with the number pop-in animation.

Do not create a dashboard full of meaningless statistics.

Every statistic must provide useful context.

### Exam countdown

If the student has an active exam countdown:
- Show the exam name.
- Show the remaining time.
- Show the relevant study progress.
- Provide access to the exam plan.

Use strong numeric typography.

Animate initial number visibility, but do not aggressively animate every second.

### Quick actions

Provide direct access to:
- Start a study run.
- Create a pack.
- Review mistakes.
- Explore department packs.

Use distinct visual treatments without turning every action into a large card.

### Empty dashboard

For a new student:
- Show a welcoming message.
- Explain how to begin.
- Offer the sample pack.
- Provide a clear first action.
- Avoid an empty dashboard with meaningless statistics.

### Loading dashboard

Use layout-matched skeletons.

Keep the page structure stable.

### Error dashboard

Show a clear retry action.

Do not replace the entire dashboard with a generic error page if only one section failed.

## 5.4 Study setup screen

This screen prepares a study session.

It must feel like a small game configuration screen.

Include:

- Selected pack.
- Number of cards.
- Study direction.
- Timer setting.
- Question order where applicable.
- Session start action.

### Timer configuration

Allow the user to:
- Enable the timer.
- Disable the timer.
- Adjust the available timer duration.

Make the selected state visually obvious.

The timer should never be enabled accidentally.

### Study direction

Support:
- Question to answer.
- Reverse mode where the answer is shown first and the student recalls the question.

Clearly communicate which direction is selected.

### Session summary

Show the relevant configuration before starting.

Use a prominent Start Studying action.

### Interaction

Selections should transition smoothly.

Use animated text swaps when explanatory labels change.

Avoid an overly complicated settings interface.

## 5.5 Active study / Flashcard screen

This is the most important screen in the entire product.

The interface must prioritise focus, speed, and readability.

It should not look like a dashboard.

### Layout

Include:

- Exit/back action.
- Session progress.
- Timer if enabled.
- Current card.
- Confidence selection.
- Answer input.
- Submit/check action.
- Reveal answer action where appropriate.
- Session controls.

Keep the actual flashcard visually dominant.

### Flashcard appearance

The card should have:
- A clean surface.
- Strong question typography.
- Clear content hierarchy.
- Subtle border.
- Enough internal spacing.
- Appropriate handling of long text.
- Support for images.

Do not cram too many controls inside the card.

### Question state

Show:
- Question content.
- Optional image.
- Card progress.
- Confidence selection.

### Confidence selection

Before revealing the answer, allow the student to indicate whether they are:
- Sure.
- Guessing.

These should be quick, unobtrusive controls.

Use lavender and lime carefully to distinguish the selected confidence state.

### Answer input

The student should be able to type their answer.

Include:
- Properly styled input.
- Submit action.
- Clear input state.
- Focus state.
- Error state.
- Keyboard-friendly behaviour.

The input must support normal typing without animations interfering.

### Answer checking

Answers should be checked against:
- The main answer.
- Accepted alternatives.

Provide an appropriate result.

### "I was right" override

If the system marks an answer incorrect but the student believes their response should count, provide an explicit override action.

This must be visible without being more prominent than the main answer feedback.

### Reveal answer

The reveal action should:
- Transition the card to the answer state.
- Present the correct answer.
- Show accepted alternatives where useful.
- Preserve image and source context.
- Allow the student to proceed.

### Card progression

After feedback:
- Allow the student to continue.
- Use smooth directional card transitions.
- Update progress.
- Avoid unnecessary confirmation dialogs.

### Timer

When enabled:
- Show a clear countdown.
- Use a subtle warning state when time is running low.
- Avoid aggressive flashing.
- Avoid distracting movement.
- Provide the correct timeout behaviour.

When disabled:
- Remove the timer entirely.
- Use the space naturally.

### Exit confirmation

If the user exits during a run, use a compact confirmation dialog.

Explain what happens to the current session according to the actual application behaviour.

Do not invent save or resume behaviour that has not been implemented.

### Mobile study experience

This screen must be exceptionally well optimised for phones.

- Flashcard occupies most of the available width.
- Controls are easy to reach.
- Input is not covered by the mobile keyboard.
- The screen respects safe areas.
- No horizontal scrolling.
- Progress remains visible.
- Buttons have comfortable touch targets.
- Text remains readable.
- Scrolling is controlled.

The study interface should feel like a dedicated mobile app.

## 5.6 Session results screen

The end of a study session should feel rewarding.

### Main result

Show:
- Final score.
- Correct answers.
- Incorrect answers.
- Accuracy.
- Cards completed.
- Time spent where available.

Use the number pop-in animation.

The score should be the visual hero.

### Result message

Display a contextual message based on performance.

Examples:
- "You're cooking."
- "Not bad. Not bad at all."
- "We found a few things to revisit."
- "Your future self appreciates this."
- "That was a respectable academic performance."

Do not make the student feel bad for performing poorly.

### Actions

Include:
- Study again.
- Review mistakes.
- Return home.

### Personal best

If the run establishes a new personal best, show a special but restrained visual moment.

Use lime as a small accent.

Do not introduce a complicated achievement system.

### Empty or incomplete session

If the user leaves early, handle the result honestly.

Do not display misleading completed-session statistics.

## 5.7 My Packs screen

This is the user's private study collection.

Include:
- Page title.
- Create pack action.
- Search.
- Relevant filters.
- Pack list/grid.
- Empty state.

### Pack item

Each pack should display:
- Name.
- Subject or topic.
- Card count.
- Last studied information where available.
- Ownership or visibility status.
- Quick study action.
- Contextual edit options.

### Visual design

Use the card-stack interaction as a distinctive visual motif.

Not every pack needs a giant illustration.

Create visual variation through:
- Small colour accents.
- Typographic treatments.
- Stacked-card previews.
- Metadata placement.

### Pack actions

Allow the existing actions:
- Open.
- Study.
- Edit.
- Delete.
- Export.
- Change visibility where supported.

Destructive actions must have confirmation.

### Empty state

Show a playful but useful message.

Offer:
- Create first pack.
- Try sample pack.
- Explore department library.

## 5.8 Create pack screen

This screen should make creating content feel straightforward.

Include:
- Pack title.
- Description if supported.
- Relevant subject/category information if supported.
- Visibility setting.
- Card creation methods.
- Save action.

### Creation methods

Provide:
1. Manual card creation.
2. Paste/import using the specified text format.
3. Copyable prompt for the student's own AI chatbot.

Do not add built-in AI generation.

The product must not call an AI service to generate content.

### Manual card creation

Allow the student to create a question and answer.

Include:
- Question input.
- Answer input.
- Accepted alternatives.
- Source.
- Image attachment where supported.
- Save card action.

Provide clear field labels and validation.

Do not make the form visually overwhelming.

### Card list preview

As cards are added, display them in a clean list.

Allow the user to:
- Edit.
- Delete.
- Reorder only if the existing functionality supports it.

Use smooth insertion and removal animations.

## 5.9 Paste/import screen

This is an important content-creation workflow.

The supported format is:

`question | answer | other answers separated by ; | source`

Build the interface around this exact format.

### Layout

Include:
- Clear heading.
- Explanation of the required format.
- Large paste area.
- Example input.
- Parse/preview action.
- Validation feedback.
- Parsed card preview.
- Import confirmation.

### Example

`What is the functional unit of the kidney? | Nephron | Renal tubule; nephronic unit | Renal physiology`

Display the format in a copyable, readable example block.

### Validation

Highlight:
- Missing question.
- Missing answer.
- Incorrect separator usage.
- Empty fields.
- Invalid lines.

Errors must be tied to the relevant line.

Do not simply display "Invalid format."

### Preview

Before importing, show every parsed card.

The user must be able to inspect the parsed content.

Provide a clear distinction between:
- Valid cards.
- Invalid lines.
- Cards that need correction.

### Animation

- Parsed cards appear with subtle staggered entrances.
- Validation errors use the local shake treatment.
- Successful parsing uses a restrained positive transition.
- Corrected lines update smoothly.

### Important

Do not silently discard invalid lines.

Do not import content without an explicit user confirmation.

## 5.10 AI prompt screen

This is a prompt-copying utility, not an AI feature.

Generate a copyable prompt that students can use in their own chatbot.

The screen should explain:
- What the prompt does.
- How to copy it.
- Where to paste it.
- How to bring the generated content back into the application.

The prompt must be easy to read and copy.

Include a prominent Copy Prompt action.

Show a clear copied state.

Do not add an AI chatbot, AI response interface, or API integration.

## 5.11 Edit pack screen

Use the same visual language as pack creation.

Allow the user to:
- Change pack information.
- Edit existing cards.
- Delete cards.
- Save changes.

Make unsaved changes clear.

Use a confirmation if the user attempts to discard meaningful unsaved changes.

## 5.12 Pack detail screen

This is the overview for an individual pack.

Include:
- Pack title.
- Description.
- Card count.
- Study action.
- Visibility.
- Source information where available.
- Card preview list.
- Relevant management actions.

If the pack is public or shared, show the relevant visibility information.

Keep the primary study action prominent.

## 5.13 Department library

This is the shared content discovery area.

The library should feel like a curated academic collection rather than a generic file directory.

Include:
- Page title.
- Search.
- Subject/topic filters.
- Featured or recommended packs where supported.
- Department pack collection.
- Submission action.

### Pack item

Show:
- Pack name.
- Subject.
- Card count.
- Author or contributor information where appropriate.
- Approval status only where relevant.
- Study or preview action.

Do not invent ratings or popularity statistics.

### Empty search

Provide a useful message and a way to clear filters.

### Empty library

Explain that the library is still growing.

Offer the pack submission workflow.

## 5.14 Pack submission screen

Allow users to submit packs to the department library.

Include:
- Pack selection.
- Submission explanation.
- Relevant source information.
- Confirmation.

Clearly explain that submissions may require admin approval.

### Submission state

Show:
- Submitting.
- Submitted successfully.
- Awaiting approval.
- Rejected or needs correction, if the backend provides that status.

Do not imply approval immediately after submission.

## 5.15 Error reporting

Students should be able to report errors in shared packs.

Include:
- Relevant pack/card context.
- Error description field.
- Submit action.
- Confirmation state.

Keep the workflow short.

Make it easy to report an incorrect answer without losing the study session.

## 5.16 WhatsApp challenge sharing

This feature allows a student to challenge another student using the same cards.

The sharing interface should feel like a playful challenge moment.

Include:
- Pack or challenge details.
- Score where available.
- Challenge message.
- Share action.

Use the native share capability where available, with a WhatsApp share option as appropriate.

The shared link should lead to the intended challenge experience.

Do not make sharing feel like an advertisement.

### Share states

- Preparing challenge.
- Link ready.
- Copied.
- Shared where the platform confirms success.
- Failed to share.

Do not claim a challenge was shared when the user merely opened a share sheet.

## 5.17 Mistakes screen

This is the student's personal mistake deck.

It should feel like a useful place to revisit weak knowledge.

Include:
- Total mistakes.
- Relevant cards.
- Subject/topic information where available.
- Study mistakes action.
- Empty state.

### Mistake card

Show:
- Question.
- Correct answer.
- Relevant source.
- Optional context about the mistake where available.

Keep the list readable.

Do not overwhelm the student with analytics.

### Empty state

Use encouraging copy.

Example:

"Nothing haunting you right now. Enjoy it."

Provide a path back to normal studying.

## 5.18 Progress screen

This screen should provide meaningful feedback about learning.

Include:
- Study streak.
- Cards studied.
- Accuracy.
- Session history.
- Weak topics.
- Calendar.

### Streak calendar

Create a clean calendar visualisation.

- Active days should be clear.
- Inactive days should be subtle.
- Today should be distinguishable.
- Do not use excessive colours.
- Use lime or lavender sparingly.

### Weak-topic report

Show areas where the student repeatedly struggles.

The report should be easy to understand.

Prioritise actionable information over decorative charts.

### Session history

Show:
- Date.
- Pack.
- Score.
- Accuracy.
- Session status where available.

Use a clean list or compact timeline.

### Personal scoreboard

Show the user's personal performance over time.

Do not introduce public leaderboards unless explicitly supported by the existing product.

### Empty progress state

Explain that the student's study activity will appear here after their first sessions.

## 5.19 Exam countdown and study planner

This feature helps distribute study cards across the days leading to an exam.

### Setup

Include:
- Exam name.
- Exam date.
- Relevant packs or cards.
- Plan creation action.

### Plan overview

Show:
- Days remaining.
- Total cards.
- Daily target.
- Cards completed.
- Remaining workload.

### Daily distribution

Display how cards are distributed across the available days.

Prioritise weaker cards/topics first where the existing planning logic supports it.

### Daily task interface

Show:
- Today's target.
- Completed progress.
- Remaining cards.
- Start studying action.

### Visual treatment

The countdown should use strong numeric typography.

The plan should feel motivating, not intimidating.

If the plan is incomplete or behind schedule, communicate that clearly without shaming the student.

## 5.20 Settings

Keep settings clean and functional.

Include only relevant existing options.

Possible groups:
- Account and access.
- Study preferences.
- Timer preferences.
- Notifications or reminders if supported.
- Offline/sync status.
- Application information.
- Feedback.

Do not add settings that have no corresponding functionality.

## 5.21 Feedback screen

Allow students to send product feedback.

Include:
- Feedback type where supported.
- Message field.
- Submit action.
- Confirmation.

Keep it simple.

Do not turn this into an unnecessarily complicated support ticket system.

## 5.22 Offline and sync states

The application must communicate offline behaviour clearly.

Include visual states for:
- Online.
- Offline.
- Syncing.
- Pending sync.
- Sync successful.
- Sync failed.

Use a small persistent status indicator where appropriate.

Offline states should not dominate the interface.

When the user is offline:
- Make available offline actions clear.
- Explain when content cannot be loaded.
- Preserve user-entered information where the application supports it.
- Do not imply that data has synced before confirmation.

### Installable experience

The application should feel appropriate as an installed home-screen application.

Consider:
- Safe-area spacing.
- Standalone display behaviour.
- Status-bar compatibility.
- Touch-friendly controls.
- Responsive viewport handling.
- Appropriate loading states.

Do not create a fake installation button if the install prompt is not available.

---

# 6. SHARED COMPONENT SYSTEM

Build a coherent reusable component library.

Do not implement each screen independently.

The following components should share visual and behavioural patterns.

## Buttons

Variants:
- Primary.
- Secondary.
- Outline.
- Ghost.
- Destructive.
- Icon-only.

All must have:
- Hover.
- Active.
- Focus.
- Disabled.
- Loading states.

## Inputs

Support:
- Default.
- Focus.
- Filled.
- Invalid.
- Disabled.
- Read-only.
- Clearable where appropriate.

## Cards

Create reusable card patterns for:
- Study packs.
- Dashboard statistics.
- Flashcards.
- Progress summaries.
- Library items.
- Session history.

Do not force every card to use the same dimensions or styling.

## Dialogs

Use for:
- Confirmations.
- Destructive actions.
- Exit study session.
- Important contextual decisions.

Dialogs must:
- Be keyboard accessible.
- Have a clear close action.
- Support mobile sizing.
- Avoid unnecessary nested dialogs.

## Toasts

Use for:
- Successful save.
- Copy confirmation.
- Submission confirmation.
- Sync status.
- Lightweight errors.

Do not use toasts for information the user needs to read for an extended period.

## Tooltips

Use sparingly.

Provide helpful descriptions for icon-only controls.

## Progress indicators

Create a consistent family:
- Linear progress.
- Circular progress.
- Session progress.
- Calendar progress.

Avoid excessive decorative progress bars.

## Empty states

Every list and content area must have a designed empty state.

An empty state should explain:
1. What is empty.
2. Why the user might be seeing it.
3. What they can do next.

## Loading states

Create skeletons that match the actual content layout.

Avoid blank screens during loading.

## Error states

Create:
- Field errors.
- Section errors.
- Full-page errors where necessary.
- Network errors.
- Sync errors.
- Validation errors.

Every error must explain the problem and offer a useful next action where possible.

---

# 7. RESPONSIVE DESIGN

Mobile is the primary design target.

The application must be excellent at narrow widths before desktop layouts are expanded.

### Mobile

- Single-column content where appropriate.
- Compact navigation.
- Full-width primary actions where useful.
- Large touch targets.
- Comfortable reading width.
- No horizontal overflow.
- Correct keyboard handling.
- Safe-area support.
- Minimal unnecessary decoration.

### Tablet

- More generous content width.
- Two-column layouts where appropriate.
- Retain mobile navigation behaviour where it makes sense.
- Avoid awkward intermediate breakpoints.

### Desktop

- Intentional sidebar.
- Controlled content width.
- More generous whitespace.
- Multi-column pack layouts.
- More complex card-stack compositions.
- Clear content hierarchy.

### Breakpoint behaviour

Do not merely shrink desktop elements.

Reconsider:
- Navigation.
- Grid structure.
- Card arrangement.
- Button placement.
- Content density.
- Dialog presentation.

Test narrow mobile screens, not only standard desktop and tablet sizes.

---

# 8. ACCESSIBILITY AND USABILITY

The product must be visually playful without sacrificing accessibility.

Requirements:

- Sufficient colour contrast.
- Keyboard navigation.
- Visible focus indicators.
- Accessible labels.
- Appropriate semantic HTML.
- Screen-reader-friendly status messages.
- Touch targets of comfortable size.
- Reduced-motion support.
- No colour-only communication of success or error.
- Inputs must have persistent labels.
- Dialogs must manage focus correctly.

Do not use placeholder text as the only field label.

Ensure flashcard content remains readable at different text lengths.

---

# 9. PERFORMANCE AND DATA CONSIDERATIONS

The application is intended for students who may have limited mobile data and modest devices.

The frontend must be lightweight.

Requirements:

- Avoid unnecessarily large animation libraries.
- Avoid loading large decorative images.
- Prefer CSS and SVG for interface illustrations.
- Optimise uploaded images.
- Lazy-load content where appropriate.
- Avoid unnecessary network requests.
- Avoid repeated refetching.
- Keep the main study interface fast.
- Avoid unnecessary background effects.
- Avoid excessive blur and filter effects.
- Avoid large video backgrounds.
- Avoid heavy 3D elements.

Animations should not make the application feel slow.

The study experience should remain responsive on low-end mobile devices.

---

# 10. IMPLEMENTATION EXPECTATIONS

Before implementation:

1. Inspect the existing project structure.
2. Identify the current framework and component architecture.
3. Inspect the downloaded font assets I will provide.
4. Identify existing reusable components.
5. Identify existing screens and routes.
6. Understand existing functionality before redesigning it.
7. Preserve the established product requirements.

### Architecture

Create:
- Shared design tokens.
- Shared typography styles.
- Reusable components.
- Reusable motion utilities.
- Consistent page layouts.
- Consistent responsive rules.

Do not duplicate the same styles and animation logic across multiple screens.

Do not rewrite functioning application logic merely to implement visual changes.

### Frontend-only scope

This directive concerns the frontend experience.

Do not:
- Introduce a new backend.
- Replace Supabase.
- Add built-in AI functionality.
- Invent unsupported application features.
- Add unnecessary third-party services.
- Change the existing data model without a clear implementation requirement.
- Create fake functionality just to make a screen look complete.

Use the existing application capabilities and data structures.

If a UI state depends on backend functionality, connect it to the existing implementation. Do not present a fake success state.

---

# 11. QUALITY CONTROL AND FINAL POLISH

Do not consider the work complete merely because all screens exist.

The entire product must feel like one coherent experience.

### Visual consistency

Check:
- Typography.
- Colour usage.
- Spacing.
- Border treatment.
- Button sizing.
- Icon consistency.
- Card geometry.
- Page hierarchy.
- Navigation behaviour.

### Motion consistency

Check:
- Number animations.
- Text transitions.
- Gooey plus reveal.
- Card-stack hover.
- Error shake.
- Input dissolve.
- Flashcard transitions.
- Button feedback.
- Page transitions.

Every motion effect should feel like it belongs to the same product.

### Functional states

Test:
- Empty states.
- Loading states.
- Error states.
- Success states.
- Disabled states.
- Long text.
- Missing images.
- Slow network.
- Offline conditions.
- Mobile keyboard.
- Small screens.

### Responsive testing

Inspect:
- Small mobile.
- Standard mobile.
- Large mobile.
- Tablet.
- Desktop.

Fix overflow, awkward spacing, and navigation issues.

### Final design standard

The finished interface should have the polish of a thoughtfully designed independent product.

It should not resemble:
- A generic student dashboard.
- A template marketplace product.
- A default component-library implementation.
- A basic flashcard clone.
- An AI-generated SaaS landing page.

It should feel like a product with its own identity.

---

# 12. THE NON-NEGOTIABLE DESIGN SIGNATURE

There are three visual signatures that should make this application recognisable.

### 1. The lavender identity

Soft lavender should be immediately associated with the product.

Use it consistently across selected states, important interactions, and visual anchors.

### 2. The organic interaction language

The gooey plus reveal, tactile buttons, smooth card-stack movement, and subtle organic transitions should create a recognisable interaction style.

Do not use these effects randomly. They should feel related.

### 3. The typographic personality

The typography should carry much of the product's character.

Strong headings, expressive numbers, carefully arranged metadata, and occasional witty microcopy should make the interface feel editorial and memorable.

### Final instruction

**Make it beautiful, but make it usable. Make it goofy, but never childish. Make it animated, but never distracting. Make it feel like a game, but never compromise the learning experience.**

The visual direction is:

**Cloud white + soft lavender + deep ink + tiny acid-lime interruptions.**

The motion direction is:

**Smooth, tactile, organic, spring-like, and deliberately restrained.**

The overall feeling should be:

**A seriously good study tool that happens to have an absurd amount of personality.**
