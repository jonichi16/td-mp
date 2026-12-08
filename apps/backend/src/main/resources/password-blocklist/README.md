# Local password blocklist

The bundled list comes from the MIT-licensed [SecLists copy of Xato’s one million most common passwords](https://github.com/danielmiessler/SecLists/blob/3c739ce9a4d12916fad711ff0ec2dedbce0d12a1/Passwords/Common-Credentials/xato-net-10-million-passwords-1000000.txt). The accompanying license covers that source.

The gzip file contains one UTF-8 entry per line. To recreate it, retain entries from 15 to 128 Unicode code points, lowercase them, add the widely published `correct horse battery staple` example, sort and deduplicate, and gzip without a filename or timestamp.
