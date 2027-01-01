// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

export const SAMPLES = [
  {
    "name": "Hello World",
    "code": "10 print \"{clr}\"\n20 print \"{down}{down}{down}\"\n30 print \"  {rvs on} hello from c64 ultimate toolbox! {rvs off}\"\n40 print \"{down}\"\n50 for i=1 to 16\n60 print \"{rvs on}                                        {rvs off}\"\n70 next i\n80 goto 80"
  },
  {
    "name": "Color Bars",
    "code": "10 print \"{clr}\"\n20 c$=\"{blk}{wht}{red}{cyn}{pur}{grn}{blu}{yel}\"\n30 c$=c$+\"{org}{brn}{lred}{dgry}{mgry}{lgrn}{lblu}{lgry}\"\n40 for y=0 to 24\n50 for x=0 to 15\n60 poke 1024+y*40+x*2,160\n70 poke 1024+y*40+x*2+1,160\n80 poke 55296+y*40+x*2,x\n90 poke 55296+y*40+x*2+1,x\n100 next x\n110 next y\n120 goto 120"
  },
  {
    "name": "Bouncing Ball",
    "code": "10 print \"{clr}\"\n20 x=1:y=1:dx=1:dy=1\n30 poke 1024+y*40+x,81\n40 poke 55296+y*40+x,1\n50 for t=1 to 20:next t\n60 poke 1024+y*40+x,32\n70 x=x+dx:y=y+dy\n80 if x<1 or x>38 then dx=-dx\n90 if y<1 or y>23 then dy=-dy\n100 goto 30"
  },
  {
    "name": "Number Guessing Game",
    "code": "10 print \"{clr}\"\n20 print \"*** number guessing game ***\"\n30 print\n40 n=int(rnd(1)*100)+1\n50 g=0\n60 print \"guess a number (1-100):\"\n70 input a\n80 g=g+1\n90 if a<n then print \"too low!\":goto 60\n100 if a>n then print \"too high!\":goto 60\n110 print \"correct! you got it in\";g;\"guesses!\"\n120 print \"play again? (y=1/n=0)\"\n130 input p\n140 if p=1 then goto 10"
  },
  {
    "name": "Maze Generator",
    "code": "10 print \"{clr}\"\n20 for i=1 to 1000\n30 r=int(rnd(1)*2)\n40 if r=0 then print \"{pur}/\";\n50 if r=1 then print \"{grn}\\\";\n60 next i\n70 goto 70"
  },
  {
    "name": "Starfield",
    "code": "10 print \"{clr}{blk}\"\n20 poke 53281,0:poke 53280,0\n30 for i=1 to 80\n40 x=int(rnd(1)*40)\n50 y=int(rnd(1)*25)\n60 c=int(rnd(1)*3)\n70 if c=0 then poke 55296+y*40+x,1\n80 if c=1 then poke 55296+y*40+x,15\n90 if c=2 then poke 55296+y*40+x,12\n100 poke 1024+y*40+x,46\n110 next i\n120 rem twinkle\n130 x=int(rnd(1)*40)\n140 y=int(rnd(1)*25)\n150 p=peek(1024+y*40+x)\n160 if p<>46 then goto 130\n170 c=int(rnd(1)*3)\n180 if c=0 then poke 55296+y*40+x,1\n190 if c=1 then poke 55296+y*40+x,15\n200 if c=2 then poke 55296+y*40+x,12\n210 goto 130"
  },
  {
    "name": "SID Sound Demo",
    "code": "10 print \"{clr}\"\n20 print \"sid sound demo\"\n30 print \"playing a simple scale...\"\n40 rem init sid\n50 for i=54272 to 54296:poke i,0:next i\n60 poke 54296,15:rem volume max\n70 poke 54277,9:rem attack/decay\n80 poke 54278,0:rem sustain/release\n90 rem c major scale frequencies\n100 data 68,69,77,78,86,87,97,34\n110 data 108,140,122,28,137,40,154,16\n120 for n=1 to 8\n130 read lo:read hi\n140 poke 54272,lo:poke 54273,hi\n150 poke 54276,17:rem gate on, triangle wave\n160 for t=1 to 500:next t\n170 poke 54276,16:rem gate off\n180 for t=1 to 100:next t\n190 next n\n200 print \"done!\""
  },
  {
    "name": "Fibonacci Sequence",
    "code": "10 print \"{clr}\"\n20 print \"fibonacci sequence\"\n30 print \"====================\"\n40 print\n50 a=0:b=1\n60 for i=1 to 20\n70 print a\n80 c=a+b\n90 a=b:b=c\n100 next i\n110 print\n120 print \"done! first 20 numbers.\""
  }
];
