# Kanban Print

Print boards made with the [Kanban plugin](https://github.com/mgmeyers/obsidian-kanban), or save them as PDF, with the columns side by side.

Printing a Kanban board from Obsidian normally gives you one long list. Kanban Print keeps the board looking like a board.

![Printing a board, step by step](images/demo.gif)

![A printed board with four columns](images/printed-board.png)

## How to use it

1. Open a board.
2. Open the command palette and choose **Kanban Print: Print board**. You can also right-click the board in the file list and choose **Print board**.
3. Adjust the preview, then select **Save as PDF** or **Print**.

![The preview window](images/preview.png)

## What you can change

- Paper: A4, Letter or A3, landscape or portrait
- Columns per page
- Text size
- Black and white
- A tick box on every card, for working on paper
- The board name on every page
- Which columns to print

Cards are moved to the next page instead of being cut in half. Only a card taller than a whole page is split.

## Good to know

- Works with boards from the Kanban plugin. It does not print the Kanban view of Obsidian Bases.
- Archived cards are not printed.
- Dates and times are printed as plain text.
- Card and tag colours from your theme are not printed.
- Emoji keep their colours in black and white.
- An embedded PDF, canvas or base is printed as its file name.
- Folded parts of a card, such as a closed callout, are printed folded.
- **For Mac, Windows and Linux.** Save as PDF is tested on all three. Print is tested on Mac so far. Using Windows or Linux? Try it and tell us how it goes!
- **Print** needs a printer set up on your computer. Without one, use **Save as PDF**.

## Changes

- **1.0.1**: Fixed text, table rows and lines of code that could be missing from the saved PDF. On a Mac, the standard font now prints as Helvetica Neue, because the system font changes its spacing on paper. Wide tables and formulas are now made smaller to fit their card. Formulas print correctly, and long numbered lists keep their numbers on the next page. Dates print as plain text when the date or time trigger was changed in the Kanban plugin. A message now appears if something is still too large and may be cut off.

## Privacy

- The plugin reads the board you print and never changes it.
- **Save as PDF** writes one file, to the place you choose. That place can be outside your vault.
- There is no tracking and no account. If a card shows a picture from a website, that picture is loaded from the website, as in Obsidian itself.

## How it was made

Made by FriDone. The code was written with the help of AI (Claude) and tested by automated checks and by hand.

This is an independent plugin. It is not made by, or connected to, the Kanban plugin's authors or Obsidian.

## Problems and ideas

Please open an issue. A small example board that shows the problem helps a lot; remove anything private first.

## Licence

[MIT](LICENSE)
