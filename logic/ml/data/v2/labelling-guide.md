# Labelling guide (English, version 1)

## Intents (11)

| Intent | Meaning | Example |
|---|---|---|
| create | Add a task or event | I have a math exam next Friday |
| change | Move, rename or edit one | move the meeting to Thursday |
| delete | Cancel or remove | cancel gym tonight |
| complete | Say something is done | I finished the lab report |
| view | Ask what is planned, or when something is | when is my exam? |
| free_time | Ask when to do something, or when free | when am I free tomorrow? |
| confirm | Yes to a suggestion | sure, book it |
| reject | No to a suggestion | nah, give me another one |
| help | Ask what the app can do, or how | how do I add a task? |
| chat | Greeting, thanks, goodbye | thanks a lot |
| unknown | Anything else | who won the football last night? |

## Tags

task, date, time, new_date, new_time, duration, priority, repeat, new_task, shift

- new_task: the new name when renaming.
- shift: a relative move, such as "back 2 hours" in "push meeting back 2 hours".
- In a change, duration, priority and repeat are the new values.
- In delete and complete, tag date and time only when they pick out the item, not when the cancelling or finishing happened.

## Rules

1. One intent per sentence.
2. Tag the exact words, without "at", "on" or "for".
3. Keep words that change the meaning: "next Friday", not "Friday".
4. date and time say which item, or when it happens. new_date and new_time are where it moves to.
5. Never guess a missing detail.
6. A day and a part of the day are separate: in "tomorrow morning", date is "tomorrow" and time is "morning". "tonight" is a date. Inside a repeat phrase, keep it whole: "every Thursday night".
- In view and free_time, keep "before", "after" and "between" inside the tag: "after 5pm", "before friday".
