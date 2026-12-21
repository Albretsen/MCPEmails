'use client';
import {useEffect,useState} from 'react';
import {useAppLocale} from '../../../components/i18n/AppLocaleProvider';
import {loadAddressBooks} from './actions';
import {directoryCopy} from './directory-copy.mjs';
import ContactSkeleton from './ContactSkeleton';
import Directory from './Directory.jsx';

export default function ContactsWorkspace() {
  const t=directoryCopy(useAppLocale()?.locale);
  const [data,setData]=useState();
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    loadAddressBooks().then(result=>{if(active)setData(result);},()=>{if(active)setData(null);});
    return ()=>{active=false;};
  },[attempt]);
  if(data===undefined)return <ContactSkeleton/>;
  if(!data)return <main className="page contact-page">
    <p role="alert">{t.partial}</p>
    <button onClick={()=>{setData(undefined);setAttempt(n=>n+1);}}>{t.refresh}</button>
  </main>;
  return <Directory {...data}/>;
}
