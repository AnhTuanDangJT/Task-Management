/**

 * Step-by-step guides and capability summaries for conversation intents.

 */



const CAPABILITIES_REPLY = `Here's what I can help you with:



• Create tasks: manually on the Tasks page, or in Chat with plain English

• Auto-schedule: split tasks into time blocks on your calendar

• View schedule: see what's planned for today, tomorrow, or this week

• Suggest times: find open slots that fit your availability

• Reschedule: move a task you just created (e.g. "Move it to Friday")

• Clarify: ask follow-up questions when details are missing



I'm built for scheduling in plain English, not general chat, weather, or coding help.



Say "how do I create a task?" for step-by-step instructions, or try an example below.`;



const TASK_FORMAT_EXAMPLE = '"finish the report" by Friday';



const GUIDES = [

  {

    id: 'create_task',

    keywords: /schedule|create|add task|block|remind|new task|make a task/i,

    title: 'Create & schedule a task',

    steps: [

      'Open Tasks from the sidebar (or Dashboard → Add task manually).',

      'Click "Add Task Manually" and fill in title, duration, deadline, and priority.',

      'Turn on Auto-schedule if you want calendar blocks created right away.',

      'You can also create tasks in Chat with plain English.',

      'Edit or complete tasks anytime from the Tasks list.',

    ],

  },

  {

    id: 'list_schedule',

    keywords: /view|show|list|calendar|what(?:'s| is) on|my schedule|my plan/i,

    title: 'View your schedule',

    steps: [

      'In Chat, ask what you have planned.',

      "Examples: \"What's on my schedule today?\", \"What is my plan of 20 september\", or \"What am I doing tomorrow?\"",

      'You can also open Schedule from the sidebar for the full calendar view.',

      'I will list your time blocks for the day or week you mention.',

    ],

  },

  {

    id: 'suggest_times',

    keywords: /free time|suggest|fit in|open slot|when can i|find time/i,

    title: 'Find free time',

    steps: [

      'Tell me the task and how long it takes.',

      'Example: "When can I fit gym for 1 hour this week?"',

      'I will scan your availability and suggest up to 3 open slots.',

      'Pick a slot and ask me to schedule it, or say "Schedule option 1."',

    ],

  },

  {

    id: 'reschedule',

    keywords: /move|reschedule|push|change deadline|shift/i,

    title: 'Reschedule a task',

    steps: [

      'Create a task first in the same chat (e.g. "Schedule 2 hours for essay by Thursday").',

      'Then send a follow-up: "Move it to Friday" or "Reschedule to next Monday."',

      'I will update the deadline and refresh your schedule blocks.',

    ],

  },

  {

    id: 'settings',

    keywords: /timezone|settings|preferences|profile|account|local/i,

    title: 'Update settings & profile',

    steps: [

      'Open Settings from the sidebar.',

      'Edit your name, email, or password under Personal Information.',

      'Set your timezone under Localization. This affects all scheduling.',

      'Click Save Profile or Save Timezone when done.',

    ],

  },

];



const GETTING_STARTED_STEPS = [

  'Start in Chat: describe one task with duration and deadline.',

  'Check Schedule to see the blocks I created.',

  'Use Tasks to view or manage everything in one list.',

  'Adjust timezone in Settings so dates match your location.',

  'Ask "what can you do?" anytime for a feature overview.',

];



function buildCapabilitiesReply() {

  return CAPABILITIES_REPLY;

}



function buildTaskFormatHint({ compact = false } = {}) {

  if (compact) {

    return `Tip: use \`"task name" by date\`, e.g. ${TASK_FORMAT_EXAMPLE}. Or tap Skip duration.`;

  }



  return [

    'Use this format so I can create the task:',

    '• Put the task in quotes, e.g. "finish the report"',

    '• Include a clear date, e.g. tomorrow, Friday, or July 8',

    '• Duration is optional. Reply with a length, or tap Skip duration',

    '• For exams/meetings, add a start time, e.g. at 6:30pm',

    '',

    `Example: ${TASK_FORMAT_EXAMPLE}`,

  ].join('\n');

}



function detectGuideTopic(text) {

  const lower = text.toLowerCase();

  for (const guide of GUIDES) {

    if (guide.keywords.test(lower)) {

      return guide;

    }

  }

  return null;

}



function formatSteps(title, steps) {

  const numbered = steps.map((step, i) => `${i + 1}. ${step}`).join('\n');

  return `${title}:\n\n${numbered}`;

}



function buildHowToReply(text) {

  const guide = detectGuideTopic(text);



  if (guide) {

    return `${formatSteps(guide.title, guide.steps)}\n\nWant help with something else? Ask "what can you do?" or name another task.`;

  }



  const intro =

    "Here's how to get started step by step:\n\n" +

    GETTING_STARTED_STEPS.map((step, i) => `${i + 1}. ${step}`).join('\n');



  return `${intro}\n\nFor a specific feature, try:\n• "How do I create a task?"\n• "How do I view my schedule?"\n• "How do I find free time?"\n• "How do I change my timezone?"`;

}



module.exports = {

  buildCapabilitiesReply,

  buildHowToReply,

  buildTaskFormatHint,

  detectGuideTopic,

};


